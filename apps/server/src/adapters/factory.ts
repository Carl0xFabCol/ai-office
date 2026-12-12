import { execFile } from 'node:child_process';
import { codex } from './codex.js';
import type { Step } from '@ai-office/shared';
export type Keys = Partial<Record<'openai' | 'anthropic', string>>;
export interface Job {
  step: Step;
  cwd: string;
  prompt: string;
  signal: AbortSignal;
  keys: Keys;
  resume?: string | undefined;
  onThread: (id: string) => void;
}
export function local(file: string, args: string[], cwd: string, signal: AbortSignal) {
  const env = { ...process.env };
  for (const k of Object.keys(env)) {
    if (/^GIT_CONFIG_KEY_\d+$/i.test(k)) continue;
    if (/KEY|SECRET|TOKEN|PASSWORD/i.test(k)) delete env[k];
  }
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
    if (!/^(npm|pnpm) (test|run (test|lint|typecheck|build))$|^node --test$|^cargo test$/.test(cmd))
      throw new Error('Comando no permitido');
    const [file, ...args] = cmd.split(' ');
    return (
      (await (process.platform === 'win32' && ['npm', 'pnpm'].includes(file!)
        ? local('cmd.exe', ['/d', '/s', '/c', cmd], cwd, signal)
        : local(file!, args, cwd, signal))) || 'Código de salida 0'
    );
  }
  if (s.engine === 'codex') return codex(signal, job);
  if (s.engine !== 'openai' && s.engine !== 'anthropic')
    throw new Error('Se requiere una respuesta manual');
  const key = keys[s.engine];
  if (!key) throw new Error('Conecta la API en Conexiones.');
  const anthropic = s.engine === 'anthropic';
  const response = await fetch(
    anthropic
      ? 'https://api.anthropic.com/v1/messages'
      : 'https://api.openai.com/v1/chat/completions',
    {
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
        ...(anthropic ? { max_tokens: 4096 } : {}),
      }),
    },
  );
  if (!response.ok)
    throw new Error(
      'El proveedor devolvió HTTP ' + response.status + '. Revisa la clave, el modelo y la cuota.',
    );
  const data = (await response.json()) as {
    content?: { text?: string }[];
    choices?: { message: { content?: string } }[];
  };
  const text = anthropic
    ? data.content?.map((b) => b.text).join('\n')
    : data.choices?.[0]?.message.content;
  if (!text?.trim()) throw new Error('El proveedor no devolvió texto');
  return text.slice(0, 60000);
}
