import { afterAll, describe, expect, it } from 'vitest';
import { agentEventSchema } from '@ai-office/shared';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';

const app = buildApp();
afterAll(async () => {
  await app.close();
});

describe('GET /health', () => {
  it('responde ok', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'ok' });
  });
});

describe('GET /api/events/sample', () => {
  it('devuelve eventos válidos', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/events/sample?count=5' });
    expect(res.statusCode).toBe(200);
    const body = res.json<{ events: unknown[] }>();
    expect(body.events).toHaveLength(5);
    for (const event of body.events) {
      expect(agentEventSchema.safeParse(event).success).toBe(true);
    }
  });

  it('rechaza un count fuera de rango', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/events/sample?count=0' });
    expect(res.statusCode).toBe(400);
  });
});

describe('loadConfig', () => {
  it('escucha solo en localhost por defecto', () => {
    expect(loadConfig({})).toEqual({ host: '127.0.0.1', port: 4100 });
  });

  it('rechaza puertos inválidos', () => {
    expect(() => loadConfig({ AI_OFFICE_PORT: 'abc' })).toThrow();
  });
});
