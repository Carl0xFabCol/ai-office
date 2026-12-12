import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { LiveMessage } from '@ai-office/shared';
import { buildApp } from '../src/app.js';
import { openDb, type OpenedDb } from '../src/db/client.js';
import { hooks, otlpLogs } from './fixtures/hooks.js';

const TOKEN = 'a'.repeat(64);
const auth = { authorization: `Bearer ${TOKEN}`, host: '127.0.0.1:4100' };
const local = { host: '127.0.0.1:4100' };

let opened: OpenedDb;
let app: FastifyInstance;

beforeEach(async () => {
  opened = openDb(':memory:');
  app = buildApp({ db: opened.db, token: TOKEN });
  await app.ready();
});
afterEach(async () => {
  await app.close();
  opened.close();
});

describe('GET /api/snapshot', () => {
  it('devuelve sesiones, agentes con consumo y eventos recientes', async () => {
    for (const input of [hooks.sessionStart, hooks.subagentStart, hooks.subagentTool]) {
      await app.inject({ method: 'POST', url: '/hooks', headers: auth, payload: input });
    }
    await app.inject({ method: 'POST', url: '/v1/logs', headers: auth, payload: otlpLogs });

    const snapshot = (
      await app.inject({ method: 'GET', url: '/api/snapshot', headers: local })
    ).json();
    expect(snapshot.sessions).toHaveLength(1);
    const agents = Object.fromEntries(snapshot.agents.map((a: { id: string }) => [a.id, a]));
    expect(agents.main).toMatchObject({ tokensIn: 1200, tokensOut: 340, status: 'active' });
    expect(agents['agent-abc']).toMatchObject({ type: 'Explore', tokensIn: 800, tokensOut: 90 });
    const times = snapshot.events.map((e: { ts: string }) => e.ts);
    expect(times).toEqual([...times].sort().reverse());
    expect(snapshot.events).toHaveLength(6);
  });
});

describe('WebSocket /api/live', () => {
  it('envía el estado inicial y después cada evento nuevo', async () => {
    const messages: LiveMessage[] = [];
    let notify: (() => void) | undefined;
    const socket = await app.injectWS(
      '/api/live',
      { headers: local },
      {
        onInit: (ws) => {
          ws.on('message', (data: Buffer) => {
            messages.push(JSON.parse(data.toString()) as LiveMessage);
            notify?.();
          });
        },
      },
    );
    const waitFor = async (count: number) => {
      while (messages.length < count) {
        await new Promise<void>((resolve) => (notify = resolve));
      }
    };

    await waitFor(1);
    expect(messages[0]?.type).toBe('snapshot');

    await app.inject({ method: 'POST', url: '/hooks', headers: auth, payload: hooks.preEdit });
    await waitFor(2);
    const live = messages[1];
    expect(live?.type).toBe('events');
    if (live?.type === 'events') {
      expect(live.events[0]).toMatchObject({ kind: 'tool.started', session: 'ses-1' });
    }
    socket.terminate();
  });

  it('rechaza conexiones que no van dirigidas a localhost', async () => {
    await expect(
      app.injectWS('/api/live', { headers: { host: 'evil.example' } }),
    ).rejects.toThrow();
  });

  it('rechaza WebSockets abiertos desde otra web', async () => {
    await expect(
      app.injectWS('/api/live', { headers: { origin: 'https://evil.example' } }),
    ).rejects.toThrow();
    const ok = await app.inject({
      method: 'GET',
      url: '/api/snapshot',
      headers: { origin: 'http://127.0.0.1:5173' },
    });
    expect(ok.statusCode).toBe(200);
  });
});
