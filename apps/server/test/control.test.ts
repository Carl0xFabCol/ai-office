import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Options, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import type { ControlState, ManagedSession } from '@ai-office/shared';
import type { QueryFn, QueryHandle } from '../src/adapters/claude-code/control.js';
import { buildApp } from '../src/app.js';
import { openDb, type OpenedDb } from '../src/db/client.js';

const TOKEN = 'b'.repeat(64);
const local = { host: '127.0.0.1:4100' };
const auth = { ...local, authorization: `Bearer ${TOKEN}` };
const NEW_ID = '33333333-3333-4333-8333-333333333333';
const OLD_ID = '44444444-4444-4444-8444-444444444444';

interface Call {
  options: Options;
  received: string[];
  closed: boolean;
  interrupted: number;
}

/**
 * Claude Code de mentira: anuncia la sesión, responde a cada mensaje y, si el mensaje
 * contiene «permiso», pide permiso para Bash antes de responder.
 */
function fakeQuery(calls: Call[]): QueryFn {
  return ({ prompt, options }) => {
    const call: Call = { options, received: [], closed: false, interrupted: 0 };
    calls.push(call);
    const id = options.resume && !options.forkSession ? options.resume : NEW_ID;
    async function* run() {
      yield { type: 'system', subtype: 'init', session_id: id };
      for await (const m of prompt as AsyncIterable<SDKUserMessage>) {
        const text = m.message.content as string;
        call.received.push(text);
        if (text.includes('permiso')) {
          const result = await options.canUseTool!('Bash', { command: 'rm -rf build' }, {
            signal: new AbortController().signal,
            toolUseID: 't1',
          } as never);
          yield { type: 'assistant', session_id: id, permiso: result?.behavior };
        }
        yield { type: 'assistant', session_id: id };
        yield { type: 'result', session_id: id, is_error: false };
      }
    }
    const iterator = run();
    const handle: QueryHandle = {
      [Symbol.asyncIterator]: () => iterator,
      interrupt: async () => {
        call.interrupted++;
      },
      close: () => {
        call.closed = true;
        void iterator.return(undefined);
      },
    };
    return handle;
  };
}

let base: string;
let project: string;
let calls: Call[];
let opened: OpenedDb;
let app: FastifyInstance;

beforeEach(async () => {
  base = mkdtempSync(join(tmpdir(), 'ai-office-control-'));
  const claudeDir = join(base, '.claude');
  const root = join(base, 'proyectos');
  project = join(root, 'tienda');
  mkdirSync(project, { recursive: true });
  const dir = join(claudeDir, 'projects', 'tienda');
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, `${OLD_ID}.jsonl`),
    JSON.stringify({ type: 'user', cwd: project, message: { role: 'user', content: 'hola' } }),
  );
  calls = [];
  opened = openDb(':memory:');
  app = buildApp({
    db: opened.db,
    token: TOKEN,
    claudeDir,
    projectsRoot: root,
    query: fakeQuery(calls),
  });
  await app.ready();
});
afterEach(async () => {
  await app.close();
  opened.close();
});

const post = (url: string, payload: object = {}, headers: Record<string, string> = auth) =>
  app.inject({ method: 'POST', url, headers, payload });
const state = async () =>
  (await app.inject({ method: 'GET', url: '/api/control', headers: auth })).json() as ControlState;
const settle = () => new Promise((r) => setTimeout(r, 20));

describe('control de sesiones', () => {
  it('exige el token en las rutas de control', async () => {
    const response = await post('/api/control/sessions', { project, prompt: 'hola' }, local);
    expect(response.statusCode).toBe(401);
    expect(calls).toHaveLength(0);
    // El token se puede leer desde el propio panel (mismo origen).
    expect(
      (await app.inject({ method: 'GET', url: '/api/control/token', headers: local })).json(),
    ).toEqual({ token: TOKEN });
  });

  it('rechaza el token desde una web ajena', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/control/token',
      headers: { ...local, origin: 'https://evil.example' },
    });
    expect(response.statusCode).toBe(403);
  });

  it('lanza una sesión en un proyecto conocido y le pasa tus mensajes', async () => {
    const outside = await post('/api/control/sessions', { project: base, prompt: 'hola' });
    expect(outside.statusCode).toBe(400);

    const started = await post('/api/control/sessions', {
      project,
      prompt: 'Arregla el login',
      role: 'qa',
      permissionMode: 'acceptEdits',
    });
    expect(started.statusCode).toBe(201);
    const session = started.json().session as ManagedSession;
    expect(session).toMatchObject({ id: NEW_ID, project, role: 'qa', status: 'working' });
    expect(calls[0]?.options).toMatchObject({
      cwd: project,
      agent: 'qa',
      permissionMode: 'acceptEdits',
    });

    await settle();
    expect((await state()).sessions[0]?.status).toBe('idle');

    expect(
      (await post(`/api/control/sessions/${NEW_ID}/messages`, { text: 'y los tests' })).statusCode,
    ).toBe(200);
    await settle();
    expect(calls[0]?.received).toEqual(['Arregla el login', 'y los tests']);
    expect(calls).toHaveLength(1);

    await post(`/api/control/sessions/${NEW_ID}/interrupt`);
    expect(calls[0]?.interrupted).toBe(1);

    await post(`/api/control/sessions/${NEW_ID}/stop`);
    expect(calls[0]?.closed).toBe(true);
    expect((await state()).sessions[0]?.status).toBe('stopped');
  });

  it('reanuda una sesión cerrada del historial al escribirle', async () => {
    const response = await post(`/api/control/sessions/${OLD_ID}/messages`, { text: 'sigue' });
    expect(response.statusCode).toBe(201);
    expect(calls[0]?.options).toMatchObject({ cwd: project, resume: OLD_ID });
    expect(calls[0]?.options.forkSession).toBeUndefined();

    const fork = await post(`/api/control/sessions/${OLD_ID}/messages`, {
      text: 'prueba otra cosa',
      fork: true,
    });
    expect(fork.json().session.id).toBe(NEW_ID);
    expect(calls[1]?.options).toMatchObject({ resume: OLD_ID, forkSession: true });

    const missing = await post(`/api/control/sessions/${NEW_ID.replace('3', '5')}/messages`, {
      text: 'hola',
    });
    expect(missing.statusCode).toBe(404);
  });

  it('pide permiso en el panel y espera tu respuesta', async () => {
    await post('/api/control/sessions', { project, prompt: 'pide permiso' });
    await settle();
    const [request] = (await state()).permissions;
    expect(request).toMatchObject({ sessionId: NEW_ID, tool: 'Bash', label: 'rm -rf build' });
    expect((await state()).sessions[0]?.status).toBe('working');

    expect(
      (await post(`/api/control/permissions/${request!.id}`, { allow: false })).statusCode,
    ).toBe(200);
    await settle();
    const after = await state();
    expect(after.permissions).toEqual([]);
    expect(after.sessions[0]?.status).toBe('idle');
    expect(
      (await post(`/api/control/permissions/${request!.id}`, { allow: true })).statusCode,
    ).toBe(404);
  });
});
