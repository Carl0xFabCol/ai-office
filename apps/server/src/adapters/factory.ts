import { execFile } from 'node:child_process';
import { codex } from './codex.js';
import { runAgent, type McpServer } from './acp.js';
import {
  checkCommands,
  isAcpEngine,
  isApiEngine,
  type ApiEngine,
  type Step,
} from '@ai-office/shared';
export type Keys = Partial<Record<ApiEngine, string>>;
const endpoints: Record<ApiEngine, string> = {
  openai: 'https://api.openai.com/v1/chat/completions',
  anthropic: 'https://api.anthropic.com/v1/messages',
  // Endpoint compatible con Chat Completions de la API de Gemini (clave de AI Studio).
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
  openrouter: 'https://openrouter.ai/api/v1/chat/completions',
  groq: 'https://api.groq.com/openai/v1/chat/completions',
};
export interface Job {
  step: Step;
  cwd: string;
  prompt: string;
  signal: AbortSignal;
  keys: Keys;
  resume?: string | undefined;
  mcp?: McpServer | undefined;
  onThread: (id: string) => void;
  onUsage?: (usage: unknown, model?: string) => void;
}
export function local(
  file: string,
  args: string[],
  cwd: string,
  signal: AbortSignal,
  extra: NodeJS.ProcessEnv = {},
) {
  const env = { ...process.env };
  for (const k of Object.keys(env)) {
    if (/^GIT_CONFIG_KEY_\d+$/i.test(k)) continue;
    if (/KEY|SECRET|TOKEN|PASSWORD/i.test(k)) delete env[k];
  }
  Object.assign(env, extra);
  return new Promise<string>((resolve, reject) => {
    const child = execFile(
      file,
      args,
      { cwd, signal, env, windowsHide: true, maxBuffer: 2_000_000, encoding: 'utf8' },
      (error, stdout, stderr) => {
        const full = (file === 'git' && !error ? stdout : stdout + '\n' + stderr).trim();
        const text =
          full.length > 60000
            ? '[Salida parcial · últimos 60 000 caracteres]\n' + full.slice(-60000)
            : full;
        if (error) reject(new Error(text || 'El comando no terminó correctamente.'));
        else resolve(text);
      },
    );
    child.stdin?.end();
  });
}
const httpHints: Record<number, string> = {
  401: 'La clave no es válida.',
  402: 'Saldo insuficiente en la cuenta del proveedor.',
  403: 'La clave no tiene acceso a este modelo.',
  404: 'El modelo no existe con ese identificador.',
  429: 'Se superó la cuota o el límite de peticiones del modelo.',
};
export function httpError(status: number) {
  const hint =
    httpHints[status] ??
    (status >= 500 ? 'El modelo no está disponible ahora. Prueba más tarde u otro modelo.' : '');
  return (
    'El proveedor devolvió HTTP ' +
    status +
    '. ' +
    (hint || 'Revisa la clave, el modelo y la cuota.')
  ).trim();
}
export async function execute(job: Job): Promise<string> {
  const { step: s, cwd, signal, keys, prompt } = job;
  const git = (...args: string[]) => local('git', args, cwd, signal);
  if (s.engine === 'diff') {
    const status = await git('status', '--short');
    const diff = await git('diff', '--no-ext-diff', '--no-textconv', 'HEAD', '--').catch(
      async (error: unknown) => {
        if (await git('rev-parse', '--verify', 'HEAD').catch(() => '')) throw error;
        return git('diff', '--cached', '--no-ext-diff', '--no-textconv', '--');
      },
    );
    return [status, diff].join('\n').trim() || 'Sin cambios';
  }
  if (s.engine === 'check') {
    const cmd = s.instruction.trim();
    if (!checkCommands.includes(cmd)) throw new Error('Comando no permitido');
    const [file, ...args] = cmd.split(' ');
    return (
      (await (process.platform === 'win32' && ['npm', 'pnpm'].includes(file!)
        ? local('cmd.exe', ['/d', '/s', '/c', cmd], cwd, signal)
        : local(file!, args, cwd, signal))) || 'Código de salida 0'
    );
  }
  if (s.engine === 'codex') return codex(signal, job);
  if (isAcpEngine(s.engine)) return runAgent(signal, { ...job, engine: s.engine });
  if (!isApiEngine(s.engine)) throw new Error('Se requiere una respuesta manual');
  const key = keys[s.engine];
  if (!key) throw new Error('Conecta la API en Ajustes → Conexiones.');
  const anthropic = s.engine === 'anthropic';
  const response = await fetch(endpoints[s.engine], {
    method: 'POST',
    signal,
    redirect: 'error',
    headers: {
      'content-type': 'application/json',
      ...(anthropic
        ? { 'x-api-key': key, 'anthropic-version': '2023-06-01' }
        : { authorization: 'Bearer ' + key }),
    },
    body: JSON.stringify({
      model: s.model,
      messages: [{ role: 'user', content: prompt }],
      // Sin límite explícito, OpenRouter reserva saldo para la salida máxima del modelo y
      // responde 402 aunque la llamada real cueste céntimos.
      max_tokens: 4096,
    }),
  });
  if (!response.ok) throw new Error(httpError(response.status));
  const data = (await response.json()) as {
    usage?: unknown;
    model?: string;
    content?: { text?: string }[];
    choices?: { message: { content?: string } }[];
  };
  job.onUsage?.(data.usage, data.model);
  const text = anthropic
    ? data.content?.map((b) => b.text).join('\n')
    : data.choices?.[0]?.message.content;
  if (!text?.trim()) throw new Error('El proveedor no devolvió texto');
  return text.slice(0, 60000);
}
