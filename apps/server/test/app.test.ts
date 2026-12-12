import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { openDb, type OpenedDb } from '../src/db/client.js';
import { hooks, otlpLogs } from './fixtures/hooks.js';

const TOKEN = 'a'.repeat(64);
const auth = { authorization: `Bearer ${TOKEN}`, host: '127.0.0.1:4100' };
const local = { host: '127.0.0.1:4100' };

let opened: OpenedDb;
let app: FastifyInstance;

beforeEach(() => {
  opened = openDb(':memory:');
  app = buildApp({ db: opened.db, token: TOKEN });
});
afterEach(async () => {
  await app.close();
  opened.close();
});

const postHook = (body: unknown, headers: Record<string, string> = auth) =>
  app.inject({ method: 'POST', url: '/hooks', headers, payload: body as object });

describe('seguridad', () => {
  it('rechaza hooks sin token o con token incorrecto', async () => {
    expect((await postHook(hooks.sessionStart, local)).statusCode).toBe(401);
    expect(
      (await postHook(hooks.sessionStart, { ...local, authorization: 'Bearer otro' })).statusCode,
    ).toBe(401);
  });

  it('rechaza peticiones que no van dirigidas a localhost', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/health',
      headers: { host: 'evil.example:4100' },
    });
    expect(res.statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: '/health', headers: local })).statusCode).toBe(
      200,
    );
  });
});

describe('POST /hooks', () => {
  it('responde {} sin decisiones para no influir en Claude Code', async () => {
    const res = await postHook(hooks.preEdit);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({});
  });

  it('rechaza cuerpos inválidos con 400', async () => {
    expect((await postHook({ foo: 1 })).statusCode).toBe(400);
  });

  it('registra una sesión completa con su subagente', async () => {
    for (const input of Object.values(hooks)) {
      expect((await postHook(input)).statusCode).toBe(200);
    }
    const sessions = (
      await app.inject({ method: 'GET', url: '/api/sessions', headers: local })
    ).json();
    expect(sessions.sessions).toHaveLength(1);
    expect(sessions.sessions[0]).toMatchObject({
      id: 'ses-1',
      project: '/Users/dev/dex-staking',
      model: 'claude-opus-5-5',
    });
    expect(sessions.sessions[0].endedAt).not.toBeNull();

    const agents = (
      await app.inject({ method: 'GET', url: '/api/sessions/ses-1/agents', headers: local })
    ).json();
    const byId = Object.fromEntries(agents.agents.map((a: { id: string }) => [a.id, a]));
    expect(byId.main).toMatchObject({ status: 'ended' });
    expect(byId['agent-abc']).toMatchObject({ type: 'Explore', status: 'ended' });

    const events = (
      await app.inject({ method: 'GET', url: '/api/events?session=ses-1', headers: local })
    ).json();
    // 14 hooks de ejemplo menos la notificación de inactividad, que se ignora.
    expect(events.events).toHaveLength(13);
  });
});

describe('POST /v1/logs', () => {
  it('suma tokens y coste a la sesión y al subagente', async () => {
    await postHook(hooks.sessionStart);
    const res = await app.inject({
      method: 'POST',
      url: '/v1/logs',
      headers: auth,
      payload: otlpLogs,
    });
    expect(res.statusCode).toBe(200);

    const sessions = (
      await app.inject({ method: 'GET', url: '/api/sessions', headers: local })
    ).json();
    expect(sessions.sessions[0]).toMatchObject({
      tokensIn: 2000,
      tokensOut: 430,
      cacheRead: 18000,
    });
    expect(sessions.sessions[0].usd).toBeCloseTo(0.0437, 6);

    const events = (
      await app.inject({ method: 'GET', url: '/api/events?session=ses-1', headers: local })
    ).json();
    const usage = events.events.filter((e: { kind: string }) => e.kind === 'usage');
    expect(usage.every((e: { project: string }) => e.project === '/Users/dev/dex-staking')).toBe(
      true,
    );
  });

  it('acepta métricas y trazas sin procesarlas', async () => {
    for (const url of ['/v1/metrics', '/v1/traces']) {
      const res = await app.inject({ method: 'POST', url, headers: auth, payload: {} });
      expect(res.statusCode).toBe(200);
    }
  });

  it('exige token', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/v1/logs',
      headers: local,
      payload: otlpLogs,
    });
    expect(res.statusCode).toBe(401);
  });
});

describe('privacidad', () => {
  it('ningún texto de prompts, respuestas ni errores llega a la base de datos', async () => {
    for (const input of Object.values(hooks)) await postHook(input);
    await app.inject({ method: 'POST', url: '/v1/logs', headers: auth, payload: otlpLogs });
    const dump = JSON.stringify(
      (await app.inject({ method: 'GET', url: '/api/events?limit=500', headers: local })).json(),
    );
    expect(dump).not.toContain('0xDEADBEEF');
    expect(dump).not.toContain('secreto');
  });
});

describe('GET /api/events/sample', () => {
  it('sigue disponible para desarrollar la interfaz', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/events/sample?count=3',
      headers: local,
    });
    expect(res.json().events).toHaveLength(3);
  });
});
