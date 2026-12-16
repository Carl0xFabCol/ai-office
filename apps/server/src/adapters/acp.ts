import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import type { AcpEngine, ApiEngine, Step } from '@ai-office/shared';

/**
 * Cliente mínimo del Agent Client Protocol (JSON-RPC por stdio, un mensaje por línea).
 * Cada intento abre un proceso del agente, crea o recupera su sesión, envía un turno y lo cierra.
 * Las credenciales llegan solo al proceso hijo de su proveedor.
 */
export interface AgentTask {
  engine: AcpEngine;
  cwd: string;
  step: Step;
  prompt: string;
  keys: Partial<Record<ApiEngine, string>>;
  resume?: string | undefined;
  /** Servidor MCP local que se monta en la sesión (el bus de AI Office). */
  mcp?: McpServer | undefined;
  onThread: (id: string) => void;
  onUsage?: (usage: unknown, model?: string) => void;
}

/** Servidor MCP por stdio, en el formato común a ACP y Codex. */
export interface McpServer {
  name: string;
  command: string;
  args: string[];
  env: Record<string, string>;
}

/** Nombre con el que los agentes ven las herramientas del bus. */
export const BUS_NAME = 'ai-office';

export interface AgentLaunch {
  file: string;
  args: string[];
  env: NodeJS.ProcessEnv;
  /** Método de `authenticate` que se debe usar tras `initialize`, si el agente lo pide. */
  auth?: string;
}

const require = createRequire(import.meta.url);
function bin(pkg: string, path: string) {
  return join(dirname(require.resolve(pkg + '/package.json')), path);
}

/** Entorno sin secretos ajenos: cada agente recibe solo la clave de su proveedor. */
export function cleanEnv(source: NodeJS.ProcessEnv = process.env) {
  const env = { ...source };
  for (const k of Object.keys(env))
    if (
      /KEY|SECRET|TOKEN|PASSWORD|ANTHROPIC_|OPENAI_|GEMINI_|GOOGLE_|^OTEL_|^CLAUDE_CODE_ENABLE_TELEMETRY$|^CLAUDE_CONFIG_DIR$/i.test(
        k,
      )
    )
      delete env[k];
  return env;
}

/**
 * Configuración propia del agente de Claude: sin los hooks ni la telemetría del Claude Code
 * del usuario (evita sesiones duplicadas) y sin su inicio de sesión de claude.ai.
 */
export function claudeConfigDir(env: NodeJS.ProcessEnv = process.env) {
  const dir = join(env.AI_OFFICE_HOME || join(homedir(), '.ai-office'), 'agents', 'claude');
  mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * OpenRouter nombra los modelos de Anthropic con proveedor y versión con punto:
 * `claude-sonnet-5-5` pasa a `anthropic/claude-sonnet-5.5`. Los ids con `/` se respetan.
 */
export function openRouterModel(model: string) {
  if (!model || model.includes('/')) return model;
  const match = /^(claude-[a-z]+-\d+)-(\d+)$/.exec(model);
  return 'anthropic/' + (match ? match[1] + '.' + match[2] : model);
}

/** Si el bus se puede montar en Gemini para esta carpeta. */
export function geminiBus(task: Pick<AgentTask, 'engine' | 'mcp'> & { cwd?: string }) {
  return (
    task.engine === 'gemini-cli' &&
    !!task.mcp &&
    !!task.cwd &&
    !existsSync(join(task.cwd, '.gemini'))
  );
}

export function agentLaunch(
  task: Pick<AgentTask, 'engine' | 'keys' | 'step'> & Partial<Pick<AgentTask, 'cwd' | 'mcp'>>,
): AgentLaunch {
  const { engine, keys, step } = task;
  const env = cleanEnv();
  let model = step.model.trim();
  if (engine === 'claude-agent') {
    // Una clave de API, nunca la suscripción de Claude Code: con ANTHROPIC_API_KEY definida
    // (aunque sea vacía con OpenRouter) el agente no usa el inicio de sesión guardado.
    if (keys.anthropic) env.ANTHROPIC_API_KEY = keys.anthropic;
    else if (keys.openrouter) {
      env.ANTHROPIC_BASE_URL = 'https://openrouter.ai/api';
      env.ANTHROPIC_AUTH_TOKEN = keys.openrouter;
      env.ANTHROPIC_API_KEY = '';
      // OpenRouter reserva saldo para la salida máxima pedida (128 000 tokens en Claude Code)
      // y responde 402 aunque el turno cueste céntimos. Un tope razonable evita el rechazo.
      env.CLAUDE_CODE_MAX_OUTPUT_TOKENS = '8192';
      model = openRouterModel(model);
    } else throw new Error('Añade una clave de Anthropic u OpenRouter en Ajustes → Conexiones.');
    if (model) env.ANTHROPIC_MODEL = model;
    env.CLAUDE_CONFIG_DIR = claudeConfigDir();
    return {
      file: process.execPath,
      args: [bin('@agentclientprotocol/claude-agent-acp', 'dist/index.js')],
      env,
    };
  }
  if (!keys.gemini) throw new Error('Añade una clave de Gemini en Ajustes → Conexiones.');
  env.GEMINI_API_KEY = keys.gemini;
  // Gemini solo carga servidores MCP en carpetas de confianza. Se confía en la carpeta solo
  // para montar el bus y solo si el proyecto no trae su propia configuración de Gemini
  // (.gemini con ajustes, políticas o hooks que podrían saltarse los permisos de AI Office).
  if (geminiBus(task)) env.GEMINI_CLI_TRUST_WORKSPACE = 'true';
  return {
    file: process.execPath,
    args: [
      bin('@google/gemini-cli', 'bundle/gemini.js'),
      '--acp',
      ...(model ? ['--model', model] : []),
    ],
    env,
    auth: 'gemini-api-key',
  };
}

interface Message {
  id?: number | string;
  method?: string;
  params?: Record<string, unknown>;
  result?: Record<string, unknown>;
  error?: { message?: string };
}
type Option = { optionId: string; kind: string };

/**
 * Lectura libre; edición solo en pasos de escritura; comandos y red, nunca sin supervisión.
 * Las herramientas del bus de AI Office se permiten: el servicio aplica sus propios límites.
 */
export function decide(kind: unknown, write: boolean, call: ToolCall = {}): 'allow' | 'reject' {
  if (isBusTool(call)) return 'allow';
  if (['read', 'search', 'think'].includes(String(kind))) return 'allow';
  if (write && ['edit', 'delete', 'move'].includes(String(kind))) return 'allow';
  return 'reject';
}

interface ToolCall {
  title?: string;
  _meta?: { 'gemini-cli'?: { mcp?: { server_name?: string } } };
}
/** Claude nombra la herramienta `mcp__ai-office__ask_role`; Gemini indica el servidor en `_meta`. */
export function isBusTool(call: ToolCall) {
  return (
    String(call.title ?? '').startsWith('mcp__' + BUS_NAME + '__') ||
    call._meta?.['gemini-cli']?.mcp?.server_name === BUS_NAME
  );
}

export function runAgent(
  signal: AbortSignal,
  task: AgentTask,
  launch: AgentLaunch = agentLaunch(task),
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(launch.file, launch.args, {
      cwd: task.cwd,
      env: launch.env,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stderr = '';
    child.stderr.on('data', (d: Buffer) => (stderr = (stderr + String(d)).slice(-2000)));
    let closed = false;
    let sessionId: string | undefined;
    let usage: unknown;
    let model = task.step.model || undefined;
    let message = '';
    let previous = '';
    let between = false;
    const pending = new Map<number, (m: Message) => void>();
    let next = 0;
    const send = (data: object) => {
      if (!closed) child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...data }) + '\n');
    };
    const request = (method: string, params: object) =>
      new Promise<Record<string, unknown>>((ok, fail) => {
        const id = next++;
        pending.set(id, (m) =>
          m.error ? fail(new Error(m.error.message || method + ' rechazado')) : ok(m.result ?? {}),
        );
        send({ id, method, params });
      });
    const finish = (error?: string) => {
      if (closed) return;
      closed = true;
      signal.removeEventListener('abort', cancel);
      if (usage) task.onUsage?.(usage, model);
      child.stdin.end();
      // Dar al agente un momento para guardar su sesión antes de cerrarlo.
      setTimeout(() => child.kill(), 1500).unref();
      if (error) reject(new Error(error));
      else resolve((message || previous).trim().slice(-60000));
    };
    function cancel() {
      if (sessionId) send({ method: 'session/cancel', params: { sessionId } });
      finish('Turno interrumpido');
    }
    signal.addEventListener('abort', cancel, { once: true });
    child.once('error', (err: NodeJS.ErrnoException) =>
      finish(`No se pudo abrir el agente (${err.code ?? 'error'}).`),
    );
    child.once('close', () =>
      finish('El agente se cerró antes de terminar.' + (stderr ? ' ' + lastLine(stderr) : '')),
    );
    child.stdin.on('error', () => finish('Se perdió la conexión con el agente.'));
    createInterface({ input: child.stdout }).on('line', (line) => {
      let msg: Message;
      try {
        msg = JSON.parse(line) as Message;
      } catch {
        return;
      }
      if (msg.id !== undefined && !msg.method) {
        pending.get(Number(msg.id))?.(msg);
        pending.delete(Number(msg.id));
        return;
      }
      if (msg.method === 'session/request_permission' && msg.id !== undefined) {
        const call = (msg.params?.toolCall ?? {}) as ToolCall & { kind?: string };
        const options = (msg.params?.options ?? []) as Option[];
        const wanted =
          decide(call.kind, task.step.write, call) === 'allow' ? 'allow_once' : 'reject_once';
        const choice = options.find((o) => o.kind === wanted);
        send({
          id: msg.id,
          result: {
            outcome: choice
              ? { outcome: 'selected', optionId: choice.optionId }
              : { outcome: 'cancelled' },
          },
        });
        return;
      }
      if (msg.id !== undefined && msg.method) {
        // Sin acceso del agente a archivos ni terminales a través del cliente.
        send({ id: msg.id, error: { code: -32601, message: 'No disponible en AI Office' } });
        return;
      }
      if (msg.method !== 'session/update') return;
      const update = (msg.params?.update ?? {}) as {
        sessionUpdate?: string;
        content?: { type?: string; text?: string };
        used?: unknown;
        cost?: unknown;
      };
      if (update.sessionUpdate === 'agent_message_chunk' && update.content?.type === 'text') {
        // Conservar el último mensaje del agente: el resultado suele ir tras las herramientas.
        if (between && message.trim()) {
          previous = message;
          message = '';
        }
        between = false;
        message += update.content.text ?? '';
      } else if (update.sessionUpdate === 'usage_update') {
        if (update.cost) usage = { ...(usage as object), cost: update.cost };
      } else if (update.sessionUpdate && update.sessionUpdate !== 'agent_thought_chunk') {
        between = true;
      }
    });
    const mounted = task.engine === 'gemini-cli' ? geminiBus(task) : !!task.mcp;
    const mcpServers =
      mounted && task.mcp
        ? [
            {
              name: task.mcp.name,
              command: task.mcp.command,
              args: task.mcp.args,
              env: Object.entries(task.mcp.env).map(([name, value]) => ({ name, value })),
            },
          ]
        : [];
    void (async () => {
      const init = await request('initialize', {
        protocolVersion: 1,
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
        clientInfo: { name: 'ai-office', title: 'AI Office', version: '0.2.0' },
      });
      const methods = (init.authMethods ?? []) as { id: string }[];
      if (launch.auth && methods.some((m) => m.id === launch.auth))
        await request('authenticate', { methodId: launch.auth });
      const caps = (init.agentCapabilities ?? {}) as { loadSession?: boolean };
      let session: Record<string, unknown> | undefined;
      if (task.resume && caps.loadSession) {
        session = await request('session/load', {
          sessionId: task.resume,
          cwd: task.cwd,
          mcpServers,
        }).catch(() => undefined);
        if (session) sessionId = task.resume;
        // Al cargar, el agente repite la conversación anterior: no forma parte de este turno.
        message = previous = '';
      }
      if (!sessionId) {
        session = await request('session/new', { cwd: task.cwd, mcpServers });
        sessionId = String(session.sessionId);
      }
      task.onThread(sessionId);
      const current = (session?.models as { currentModelId?: string } | undefined)?.currentModelId;
      model = model ?? current;
      const turn = await request('session/prompt', {
        sessionId,
        prompt: [{ type: 'text', text: task.prompt }],
      });
      usage = { ...(turn.usage as object), ...(usage as object) };
      const stop = String(turn.stopReason);
      if (stop !== 'end_turn')
        return finish('El agente terminó sin completar el turno (' + stop + ').');
      if (!(message || previous).trim()) return finish('El agente no devolvió texto.');
      finish();
    })().catch((err: Error) => finish(err.message + (stderr ? ' ' + lastLine(stderr) : '')));
  });
}

function lastLine(text: string) {
  const line = text.trim().split(/\r?\n/).filter(Boolean).pop() ?? '';
  // Nunca devolver algo que parezca una clave.
  return line.replace(/[A-Za-z0-9_-]{24,}/g, '…').slice(0, 300);
}
