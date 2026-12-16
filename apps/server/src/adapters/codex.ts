import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import type { Step } from '@ai-office/shared';
import { resolveCodexExecutable } from './codex-executable.js';
import type { McpServer } from './acp.js';

type Usage = Record<string, number>;

interface Packet {
  id?: number | string;
  method?: string;
  error?: unknown;
  result?: {
    account?: { type: string } | null;
    thread?: { id: string };
    model?: string;
    authUrl?: string;
  };
  params?: {
    item?: { type: string; text?: string };
    turn?: { status: string; id: string };
    turnId?: string;
    tokenUsage?: { total: Usage; last: Usage };
  };
}
export interface CodexTask {
  cwd: string;
  step: Step;
  prompt: string;
  resume?: string | undefined;
  mcp?: McpServer | undefined;
  onThread: (id: string) => void;
  onUsage?: (usage: unknown, model?: string) => void;
}
// One local App Server per turn. Credentials stay in the official client.
export function codex(signal: AbortSignal, task?: CodexTask, login = false): Promise<string> {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    for (const name of Object.keys(env)) if (/_API_KEY$/i.test(name)) delete env[name];
    const file = resolveCodexExecutable(env);
    const script = file.endsWith('.js');
    const child = spawn(
      script ? process.execPath : file,
      script ? [file, 'app-server'] : ['app-server'],
      {
        env,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'ignore'],
      },
    );
    let output = '',
      closed = false;
    let model = task?.step.model;
    let turnId: string | undefined;
    let baseline: Usage | undefined;
    let usage: Usage | undefined;
    const finish = (error?: string) => {
      if (closed) return;
      closed = true;
      signal.removeEventListener('abort', cancel);
      child.stdin.end();
      child.kill();
      if (usage) task?.onUsage?.(usage, model);
      if (error) reject(new Error(error));
      else resolve(output);
    };
    function cancel() {
      finish('Turno interrumpido');
    }
    signal.addEventListener('abort', cancel, { once: true });
    child.once('error', (err: NodeJS.ErrnoException) =>
      finish(
        `No se pudo abrir Codex (${err.code ?? 'error'}). Revisa permisos y AI_OFFICE_CODEX_PATH.`,
      ),
    );
    child.once('close', () => finish('Codex se cerró antes de completar el turno.'));
    child.stdin.on('error', () => finish('Se perdió la conexión con Codex.'));
    if (signal.aborted) return cancel();
    const send = (data: object) => child.stdin.write(JSON.stringify(data) + '\n');
    const request = (id: number, method: string, params: object) => send({ id, method, params });
    const lines = createInterface({ input: child.stdout });
    lines.on('line', (line) => {
      if (closed) return;
      let msg: Packet;
      try {
        msg = JSON.parse(line) as Packet;
      } catch {
        return;
      }
      const { method, id, result, params } = msg;
      if (method && id != null) {
        // Never grant extra permissions on behalf of the user.
        send({ id, error: { code: -32601, message: 'Autorización adicional no disponible' } });
        return;
      }
      if (msg.error)
        return finish('Codex rechazó la operación. Comprueba sesión, versión y modelo.');
      if (id === 1) {
        send({ method: 'initialized' });
        if (login) request(5, 'account/login/start', { type: 'chatgpt' });
        else request(2, 'account/read', { refreshToken: false });
      } else if (id === 5) {
        if (!result?.authUrl) return finish('No se pudo iniciar el acceso');
        resolve(result.authUrl);
      } else if (method === 'account/login/completed') finish();
      else if (id === 2) {
        if (result?.account?.type !== 'chatgpt')
          return finish('Conecta una cuenta de ChatGPT en Codex.');
        if (!task) {
          output = 'ChatGPT conectado';
          return finish();
        }
        request(3, task.resume ? 'thread/resume' : 'thread/start', {
          ...(task.resume ? { threadId: task.resume } : {}),
          cwd: task.cwd,
          sandbox: task.step.write ? 'workspace-write' : 'read-only',
          approvalPolicy: 'never',
          ...(task.step.model ? { model: task.step.model } : {}),
          ...(task.mcp
            ? {
                config: {
                  ['mcp_servers.' + task.mcp.name]: {
                    command: task.mcp.command,
                    args: task.mcp.args,
                    env: task.mcp.env,
                    // Una consulta a otro rol puede tardar minutos.
                    tool_timeout_sec: 600,
                    // Con approvalPolicy never, Codex bloquea las herramientas MCP sin aprobar.
                    default_tools_approval_mode: 'approve',
                    startup_timeout_sec: 20,
                  },
                },
              }
            : {}),
        });
      } else if (id === 3 && task) {
        model = result?.model ?? model;
        const threadId = result?.thread?.id;
        if (!threadId) return finish('Codex no devolvió un hilo');
        task.onThread(threadId);
        request(4, 'turn/start', {
          threadId,
          input: [{ type: 'text', text: task.prompt, text_elements: [] }],
        });
      } else if (method === 'turn/started') {
        turnId = params?.turn?.id;
      } else if (method === 'thread/tokenUsage/updated' && params?.tokenUsage && task) {
        const { total, last } = params.tokenUsage;
        if (!turnId || (params.turnId && params.turnId !== turnId)) return;
        // El total incluye los turnos anteriores. Al reanudar, el primer incremento es "last".
        if (!baseline && task.resume) {
          baseline = Object.fromEntries(
            Object.entries(total).map(([k, v]) => [k, Math.max(0, v - (last[k] ?? 0))]),
          );
        }
        usage = Object.fromEntries(
          Object.entries(total).map(([k, v]) => [k, Math.max(0, v - (baseline?.[k] ?? 0))]),
        );
      } else if (method === 'item/completed' && params?.item?.type === 'agentMessage')
        output = (output + '\n' + params.item.text).trim().slice(-60000);
      else if (method === 'turn/completed')
        finish(
          params?.turn?.status === 'completed' && output
            ? undefined
            : 'El turno de Codex no produjo un resultado válido.',
        );
    });
    request(1, 'initialize', {
      clientInfo: { name: 'ai_office', title: 'AI Office', version: '2.0.0' },
      capabilities: {},
    });
  });
}
