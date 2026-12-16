import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import {
  flowSchema,
  step,
  templates,
  repairFailure,
  contextFor,
  createRun,
  missingOutputs,
  type Run,
} from '@ai-office/shared';
import { buildApp } from '../src/app.js';
import { openDb, type OpenedDb } from '../src/db/client.js';
import { factoryRuns } from '../src/db/schema.js';
let app: FastifyInstance, opened: OpenedDb, home: string;
const token = 'a'.repeat(64);
const headers = { host: 'localhost', authorization: 'Bearer ' + token };
function boot() {
  opened = openDb(join(home, 'data.sqlite'));
  app = buildApp({ db: opened.db, home, token });
}
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'office-v2-'));
  boot();
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await app.close();
  opened.close();
  rmSync(home, { recursive: true, force: true });
});
const post = (path: string, payload: object) =>
  app.inject({ method: 'POST', url: '/api/factory/' + path, headers, payload });
async function create(steps = templates[2]!.steps) {
  const res = await post('create', {
    mode: 'open',
    input: {
      goal: 'Objetivo privado',
      criteria: 'Pruebas',
      project: home,
      flow: { name: 'Prueba', parallel: 2, steps },
    },
  });
  expect(res.statusCode).toBe(200);
  return res.json<Run>();
}
const act = (r: Run, op: string, id = 'start', text = 'Resultado privado') =>
  post('action', { id: r.id, revision: r.revision, step: id, op, text });
describe('Factoría', () => {
  it('resume el progreso sin pasos omitidos y solo incluye el detalle solicitado', async () => {
    const r = await create([
      step('start', 'Decidir', 'human', [], 'Instrucción privada'),
      { ...step('error', 'Revisar', 'human', ['start']), when: 'failure' },
    ]);
    await act(r, 'start');
    const other = await create();
    const url = '/api/factory?view=summary';
    const list = await app.inject({ url, headers });
    expect(list.headers['cache-control']).toBe('no-store');
    expect(list.body).not.toContain('Resultado privado');
    expect(list.body).not.toContain('Instrucción privada');
    expect(list.json().selected).toBeNull();
    expect(list.json().runs).toContainEqual(
      expect.objectContaining({ id: r.id, done: 1, total: 1, status: 'Completada' }),
    );
    const detail = await app.inject({ url: url + '&run=' + other.id, headers });
    expect(detail.json().selected.id).toBe(other.id);
    expect(detail.body).not.toContain('Resultado privado');
    expect((await app.inject({ url, headers: { host: 'localhost' } })).statusCode).toBe(401);
  });
  it('permite reponer un fallo sin cambiar su estado y excluye las ramas omitidas', async () => {
    const r = await create([
      step('start', 'Decidir', 'human'),
      step('pass', 'Aceptar', 'human', ['start']),
      { ...step('error', 'Revisar', 'human', ['start', 'pass']), when: 'failure' },
    ]);
    await act(r, 'reject');
    await app.close();
    opened.close();
    boot();
    const restored: Run = (await app.inject({ url: '/api/factory', headers })).json().runs[0];
    const next = restored.flow.steps[2]!;
    expect(missingOutputs(restored, next)).toEqual(['start']);
    const updated = (await act(restored, 'restore')).json<Run>();
    expect(updated.states.start!.status).toBe('failed');
    expect(missingOutputs(updated, next)).toEqual([]);
    expect(contextFor(updated, next)).toContain('Resultado privado');
    expect(contextFor(updated, next)).not.toContain('Sin resultado');
    expect((await act(updated, 'restore')).statusCode).toBe(409);
  });
  it('pasa el traspaso estructurado en lugar del último mensaje', () => {
    const flow = {
      name: 'T',
      parallel: 1,
      steps: [step('a', 'Hacer', 'codex'), step('b', 'Revisar', 'human', ['a'])],
    };
    const run = createRun({ goal: 'G', criteria: 'C', project: home, flow }, 'id');
    run.states.a = {
      status: 'done',
      count: 1,
      output: 'Mensaje largo del agente',
      handoff: {
        summary: 'Formulario listo',
        files: ['src/form.tsx'],
        tests: [],
        questions: ['¿Validar el correo?'],
      },
    };
    const text = contextFor(run, flow.steps[1]!);
    expect(text).toContain(
      'Traspaso\nFormulario listo\n\nArchivos\n- src/form.tsx\n\nPreguntas abiertas\n- ¿Validar el correo?',
    );
    expect(text).not.toContain('Mensaje largo');
  });
  it('rechaza comandos no admitidos y dependencias duplicadas al importar', () => {
    const flow = { name: 'Validación', parallel: 1 };
    const test = step('test', 'Probar', 'check', [], 'npm run typecheck');
    expect(flowSchema.safeParse({ ...flow, steps: [test] }).success).toBe(true);
    expect(
      flowSchema.safeParse({ ...flow, steps: [{ ...test, instruction: 'npm run otro' }] }).success,
    ).toBe(false);
    expect(
      flowSchema.safeParse({ ...flow, steps: [test, step('b', 'B', 'human', ['test', 'test'])] })
        .success,
    ).toBe(false);
  });
  const dashboard = async () => (await app.inject({ url: '/api/factory/art', headers })).json();
  it.each(['openai', 'openrouter'])(
    'genera una sola imagen con %s, recupera el progreso y revierte los reintentos',
    async (engine) => {
      const b64 =
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIW2P4//8/AwAI/AL+KDvKAAAAAElFTkSuQmCC';
      const fetchImage = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () =>
        Response.json({
          data: [{ b64_json: b64 }],
          usage: { input_tokens: 22, output_tokens: 11 },
        }),
      );
      vi.stubGlobal('fetch', fetchImage);
      await post('key', { engine, key: 'private-key' });
      if (engine === 'openrouter') {
        await post('key', { engine: 'openai', key: 'other-key' });
        await post('art/settings', { provider: engine, model: 'brand/model' });
      }
      const r = (
        await post('create', {
          mode: 'open',
          art: true,
          input: {
            project: home,
            goal: 'Una fábrica',
            criteria: 'No compartir',
            flow: templates[2],
          },
        })
      ).json<Run>();
      await expect.poll(async () => (await dashboard()).images[0]?.version).toBeTruthy();
      const state = await dashboard();
      expect(state.images[0].model).toContain(
        engine === 'openrouter' ? 'brand/model' : 'gpt-image',
      );
      expect(JSON.stringify(state)).not.toContain('private-key');
      const [url, init] = fetchImage.mock.calls[0]!;
      expect(url).toBe(
        engine === 'openrouter'
          ? 'https://openrouter.ai/api/v1/images'
          : 'https://api.openai.com/v1/images/generations',
      );
      expect(init.body).toContain('Una fábrica');
      expect(init.body).toContain('Definir alcance');
      expect(init.body).not.toContain('No compartir');
      const version = state.images[0].version;
      const args = { project: r.project, plan: r.id };
      const accepted = (await act(r, 'start')).json<Run>();
      expect((await dashboard()).plans[0].parts[0].done).toBe(true);
      await post('art', { ...args, op: 'disable' });
      expect((await post('art/image', { version })).statusCode).toBe(404);
      await app.close();
      opened.close();
      boot();
      expect((await post('art', { ...args, op: 'enable' })).statusCode).toBe(200);
      expect((await post('art/image', { version })).json().src).toBe(
        'data:image/png;base64,' + b64,
      );
      expect((await dashboard()).plans[0].parts[0].done).toBe(true);
      await act(accepted, 'retry');
      expect((await dashboard()).plans[0].parts[0].done).toBe(false);
      expect(fetchImage).toHaveBeenCalledTimes(1);
    },
  );
  it('solo activa imágenes bajo petición y permite reintentar tras un fallo del proveedor', async () => {
    const r = await create();
    const args = { project: r.project, plan: r.id, op: 'enable' };
    expect((await dashboard()).images).toEqual([]);
    expect((await post('art', args)).statusCode).toBe(400);
    await post('key', { engine: 'openrouter', key: 'key' });
    vi.stubGlobal('fetch', async () => new Response('error privado', { status: 403 }));
    await post('art', args);
    await expect.poll(async () => (await dashboard()).images[0].error).toContain('HTTP 403');
    expect(JSON.stringify(await dashboard())).not.toContain('error privado');
    expect((await act(r, 'start')).statusCode).toBe(200);
  });
  it('limita la corrección automática y transfiere el fallo al hilo original', async () => {
    const code = { ...step('code', 'Desarrollo', 'codex'), write: true, attempts: 2 };
    const check = { ...step('test', 'Prueba', 'check', ['code'], 'npm test'), repair: 'code' };
    const r = await create([code, check]);
    r.automatic = true;
    r.states.code = { count: 1, status: 'done', session: 'hilo' };
    r.states.test = { count: 1, status: 'failed', output: 'Falla el caso 3' };
    expect(repairFailure(r, check)).toBe(true);
    expect(r.states.code.session).toBe('hilo');
    expect(contextFor(r, code)).toContain('Falla el caso 3');
    r.states.code = { count: 2, status: 'done' };
    r.states.test = { count: 1, status: 'failed', output: 'Falla el caso 3' };
    expect(repairFailure(r, check)).toBe(false);
  });
  it('revisa una rama aislada y solo integra el commit aprobado con el origen limpio', async () => {
    const repo = join(home, 'repo');
    const git = (cwd: string, ...args: string[]) =>
      execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], {
        cwd,
        encoding: 'utf8',
      }).trim();
    git(home, 'init', '-q', '-b', 'main', repo);
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'base');
    const res = await post('create', {
      mode: 'branch',
      input: { goal: 'Prueba', project: repo, criteria: '', flow: templates[2] },
    });
    expect(res.statusCode).toBe(200);
    const r = res.json<Run>();
    writeFileSync(join(r.project, 'new.txt'), 'contenido');
    git(r.project, 'add', 'new.txt');
    git(r.project, 'commit', '-q', '-m', 'cambio');
    const head = git(r.project, 'rev-parse', 'HEAD');
    const accepted = (await act(r, 'start')).json<Run>();
    const args = { id: r.id, revision: accepted.revision };
    expect((await post('review', args)).json().diff).toContain('contenido');
    writeFileSync(join(repo, 'pending.txt'), 'local');
    expect((await post('review', { ...args, merge: head })).statusCode).toBe(409);
    rmSync(join(repo, 'pending.txt'));
    expect((await post('review', { ...args, merge: head })).statusCode).toBe(200);
    expect(git(repo, 'rev-parse', 'HEAD')).toBe(head);
  }, 30000);
  it('exige autorización y rechaza ciclos', async () => {
    expect(
      (await app.inject({ url: '/api/factory', headers: { host: 'localhost' } })).statusCode,
    ).toBe(401);
    expect(
      flowSchema.safeParse({
        name: 'x',
        parallel: 1,
        steps: [step('a', 'A', 'human', ['b']), step('b', 'B', 'human', ['a'])],
      }).success,
    ).toBe(false);
  });
  it('conserva decisiones sin copiar el texto en SQLite y rechaza dobles envíos', async () => {
    const r = await create();
    expect((await act(r, 'start')).statusCode).toBe(200);
    expect((await act(r, 'start')).statusCode).toBe(409);
    const row = opened.db.select().from(factoryRuns).get()!;
    expect(row.state).not.toContain('privado');
    await app.close();
    opened.close();
    boot();
    const restored = (await app.inject({ url: '/api/factory', headers })).json().runs[0] as Run;
    expect(restored.states.start!.status).toBe('done');
    expect(restored.states.start!.output).toBeUndefined();
    expect((await act(restored, 'restore')).statusCode).toBe(200);
  });
  it('aplica dependencias, pausa, fallos e invalidación al repetir', async () => {
    const r = await create([
      step('a', 'A', 'human'),
      step('b', 'B', 'human', ['a']),
      { ...step('c', 'C', 'human', ['a']), when: 'failure' },
    ]);
    expect((await act(r, 'start', 'b')).statusCode).toBe(409);
    const paused = (await act(r, 'pause')).json<Run>();
    expect((await act(paused, 'start', 'a')).statusCode).toBe(409);
    const active = (await act(paused, 'resume')).json<Run>();
    const rejected = (await act(active, 'reject', 'a')).json<Run>();
    expect(rejected.states.b!.status).toBe('skipped');
    const fixed = (await act(rejected, 'start', 'c')).json<Run>();
    const retry = (await act(fixed, 'retry', 'a')).json<Run>();
    expect(retry.states.c!.status).toBe('pending');
    const done = (await act(retry, 'start', 'a')).json<Run>();
    expect(done.states.c!.status).toBe('skipped');
    expect((await act(done, 'start', 'b')).json<Run>().states.b!.status).toBe('done');
  });
  it('ejecuta comprobaciones locales sin consumir una API', async () => {
    const run = await create([step('test', 'Pruebas', 'check', [], 'node --test')]);
    expect((await act(run, 'start', 'test')).json<Run>().states.test!.status).toBe('running');
    await expect
      .poll(
        async () =>
          (await app.inject({ url: '/api/factory', headers })).json().runs[0].states.test.status,
        { timeout: 10000 },
      )
      .toBe('done');
  });
  it.each(['openai', 'anthropic', 'gemini', 'openrouter', 'groq'] as const)(
    'no expone claves de %s y permite revocarlas',
    async (engine) => {
      const saved = await post('key', { engine, key: 'secreto-local' });
      expect(saved.json()).toEqual({ ok: true, keys: [engine], stored: false });
      expect((await app.inject({ url: '/api/factory/key', headers })).json()).toEqual({
        keys: [engine],
        stored: false,
      });
      const info = await app.inject({ url: '/api/factory', headers });
      expect(info.body).not.toContain('secreto-local');
      expect(info.json().keys).toEqual([engine]);
      await post('key', { engine, key: '' });
      expect((await app.inject({ url: '/api/factory', headers })).json().keys).toEqual([]);
    },
  );
  it('exige modelo y clave del proveedor correcto sin gastar intentos', async () => {
    const engine = 'openrouter';
    const first = step('review', 'Revisión', engine);
    expect(flowSchema.safeParse({ name: 'API', parallel: 1, steps: [first] }).success).toBe(false);
    expect((await post('key', { engine: 'otro', key: 'clave' })).statusCode).toBe(400);
    expect((await post('key', { engine, key: 'clave\r\nsegunda' })).statusCode).toBe(400);
    await post('key', { engine: 'openai', key: 'clave' });
    const run = await create([{ ...first, model: 'proveedor/modelo' }]);
    expect((await act(run, 'start', first.id)).statusCode).toBe(409);
    const current = (await act(run, 'auto')).json<Run>();
    expect(current.automatic).toBe(false);
    expect(current.states.review).toEqual({ status: 'pending', count: 0 });
  });
  it('ejecuta los pasos de rol con el agente asignado y sus instrucciones', async () => {
    const office = (method: 'GET' | 'PUT', url: string, payload?: object) =>
      app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
    const agents = (await office('GET', '/api/agents')).json().agents;
    expect(agents.map((a: { id: string }) => a.id)).toContain('claude-sonnet');
    const qa = (await office('GET', '/api/roles'))
      .json()
      .roles.find((r: { id: string }) => r.id === 'qa');
    expect(qa.agent).toBe('claude-sonnet');
    const review = { ...step('review', 'Revisión', 'role'), role: 'qa' };
    expect(
      flowSchema.safeParse({ name: 'Rol', parallel: 1, steps: [{ ...review, role: undefined }] })
        .success,
    ).toBe(false);
    const run = await create([review]);
    // El agente de Claude necesita una clave de Anthropic u OpenRouter.
    expect((await act(run, 'start', 'review')).json().error).toContain('Claude');
    await office('PUT', '/api/roles/qa/agent', { agent: null });
    expect((await act(run, 'start', 'review')).json().error).toContain('Asigna un agente');
    expect((await office('PUT', '/api/roles/qa/agent', { agent: 'no-existe' })).statusCode).toBe(
      404,
    );
    const api = { id: 'revisor', name: 'Revisor', engine: 'openai', model: 'modelo-api' };
    const saved = await office('PUT', '/api/agents', { agents: [...agents, api] });
    expect(saved.statusCode).toBe(200);
    await office('PUT', '/api/roles/qa/agent', { agent: 'revisor' });
    const writer = await create([{ ...review, write: true }]);
    expect((await act(writer, 'start', 'review')).json().error).toContain('no puede editar');
    const fetchChat = vi.fn<typeof fetch>(async () =>
      Response.json({
        choices: [{ message: { content: 'Revisado' } }],
        usage: { prompt_tokens: 3, completion_tokens: 2 },
      }),
    );
    vi.stubGlobal('fetch', fetchChat);
    await post('key', { engine: 'openai', key: 'clave' });
    expect((await act(run, 'start', 'review', 'Revisa el cambio')).statusCode).toBe(200);
    await expect
      .poll(async () => (await app.inject({ url: '/api/factory', headers })).json().runs)
      .toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: run.id,
            states: { review: expect.objectContaining({ status: 'done' }) },
          }),
        ]),
      );
    const body = JSON.parse(String(fetchChat.mock.calls[0]![1]!.body));
    expect(body.model).toBe('modelo-api');
    const prompt = JSON.stringify(body.messages);
    expect(prompt).toContain('# Rol: QA');
    expect(prompt).toContain('Revisa el cambio');
    // Quitar el agente de la biblioteca deja el rol sin asignar.
    await office('PUT', '/api/agents', { agents });
    expect(
      (await office('GET', '/api/roles')).json().roles.find((r: { id: string }) => r.id === 'qa')
        .agent,
    ).toBeNull();
  });
  it('encadena pruebas automáticamente y se detiene ante una decisión', async () => {
    const r = await create([
      step('first', 'Primera', 'check', [], 'node --test'),
      step('next', 'Segunda', 'check', ['first'], 'node --test'),
      step('gate', 'Revisión', 'human', ['next']),
    ]);
    expect((await act(r, 'auto')).statusCode).toBe(200);
    await expect
      .poll(
        async () =>
          (await app.inject({ url: '/api/factory', headers })).json().runs[0].states.next.status,
        { timeout: 10000 },
      )
      .toBe('done');
    const current = (await app.inject({ url: '/api/factory', headers })).json().runs[0];
    expect(current.automatic).toBe(false);
    expect(current.states.gate.status).toBe('pending');
  });
});
