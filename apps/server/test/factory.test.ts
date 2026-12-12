import { afterEach, beforeEach, describe, expect, it } from 'vitest';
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
  it('no expone claves y permite revocarlas', async () => {
    await post('key', { engine: 'openai', key: 'secreto-local' });
    const info = await app.inject({ url: '/api/factory', headers });
    expect(info.body).not.toContain('secreto-local');
    expect(info.json().keys).toEqual(['openai']);
    await post('key', { engine: 'openai', key: '' });
    expect((await app.inject({ url: '/api/factory', headers })).json().keys).toEqual([]);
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
