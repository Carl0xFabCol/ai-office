import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { step } from '@ai-office/shared';
import { resolveCodexExecutable } from '../src/adapters/codex-executable.js';
import { codex } from '../src/adapters/codex.js';

let home: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'office codex '));
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(home, { recursive: true, force: true });
});

function install(name: string, contents = '') {
  const file = join(home, name);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, contents, { mode: 0o755 });
  return file;
}

it('localiza Codex Desktop sin PATH y respeta una ruta explícita', () => {
  const env = { LOCALAPPDATA: home, USERPROFILE: home };
  const file = install('OpenAI/Codex/bin/b01/codex.exe');
  install('OpenAI/Codex/bin/b02/rg.exe');
  expect(resolveCodexExecutable(env, true)).toBe(file);
  const other = install('otra carpeta/codex.exe');
  expect(resolveCodexExecutable({ ...env, AI_OFFICE_CODEX_PATH: other }, true)).toBe(other);
  expect(() => resolveCodexExecutable({ ...env, AI_OFFICE_CODEX_PATH: 'otro' }, true)).toThrow(
    'AI_OFFICE_CODEX_PATH',
  );
});

it('resuelve npm en Windows y el binario del PATH en Unix', () => {
  const cli = install('npm/node_modules/@openai/codex/bin/codex.js');
  expect(resolveCodexExecutable({ APPDATA: home, USERPROFILE: home }, true)).toBe(cli);
  const file = install('codex');
  expect(resolveCodexExecutable({ PATH: home }, false)).toBe(file);
});

it('completa un turno reanudado y cuenta solo sus tokens una vez', async () => {
  const cli = install(
    'codex.js',
    `
    const send = msg => console.log(JSON.stringify(msg));
    import('node:readline').then(({ createInterface }) => {
      createInterface({input:process.stdin}).on('line', line => {
        const {id,method} = JSON.parse(line);
        if (method === 'initialize') send({id});
        if (method === 'account/read') send({id,result:{account:{type:'chatgpt'}}});
        if (method === 'thread/resume') send({id,result:{thread:{id:'h'},model:'modelo'}});
        if (method === 'turn/start') {
          send({method:'turn/started',params:{turn:{id:'t'}}});
          for (const n of [55,60]) send({method:'thread/tokenUsage/updated',params:{
            turnId:'t',tokenUsage:{total:{inputTokens:n},last:{inputTokens:5}}
          }});
          send({method:'item/completed',params:{item:{type:'agentMessage',text:'listo'}}});
          send({method:'turn/completed',params:{turn:{status:'completed'}}});
        }
      });
    });
  `,
  );
  vi.stubEnv('AI_OFFICE_CODEX_PATH', cli);
  const onUsage = vi.fn();
  const text = await codex(AbortSignal.timeout(4000), {
    step: step('code', 'Desarrollo', 'codex'),
    cwd: home,
    prompt: 'prueba',
    resume: 'h',
    onThread: vi.fn(),
    onUsage,
  });
  expect(text).toBe('listo');
  expect(onUsage).toHaveBeenCalledExactlyOnceWith({ inputTokens: 10 }, 'modelo');
});
