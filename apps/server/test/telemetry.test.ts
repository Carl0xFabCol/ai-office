import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { apiEngines, step, type AgentEvent, type Snapshot } from '@ai-office/shared';
import { executorTelemetry, normalizeUsage } from '../src/adapters/telemetry.js';
import { buildApp } from '../src/app.js';
import { openDb } from '../src/db/client.js';

describe('Telemetría de las entregas', () => {
  it('conserva únicamente los totales finales de cada turno de Codex, incluso al cerrar', () => {
    const events: AgentEvent[] = [];
    const telemetry = executorTelemetry(
      'local',
      () => new Date(),
      (batch) => events.push(...batch),
      vi.fn(),
    );
    const trace = telemetry.start({ provider: 'codex', project: '/proyecto', model: '' });
    trace.onUsage({ inputTokens: 50, outputTokens: 3 });
    trace.onUsage(
      { inputTokens: 100, cachedInputTokens: 40, outputTokens: 12, reasoningOutputTokens: 5 },
      'modelo',
    );
    telemetry.close();
    trace.finish(false);
    expect(events.map((e) => e.kind)).toEqual(['session.started', 'usage', 'session.ended']);
    expect(events[1]).toMatchObject({
      model: 'modelo',
      usage: { in: 100, out: 12, cacheRead: 40 },
    });
    expect(events[2]).toMatchObject({ status: 'error', durationMs: expect.any(Number) });
  });

  it('descarta el consumo ilegible y admite el de las imágenes', () => {
    expect(normalizeUsage({ cost: -1, prompt_tokens: NaN, completion_tokens: 'x' })).toBeNull();
    expect(
      normalizeUsage({
        input_tokens: 60,
        output_tokens: 8,
        input_tokens_details: { cached_tokens: 10 },
      }),
    ).toMatchObject({ in: 60, out: 8, cacheRead: 10 });
  });

  it.each(apiEngines)(
    'registra consumo, proveedor y presupuesto de %s sin el contenido privado',
    async (engine) => {
      const home = mkdtempSync(join(tmpdir(), 'office-telemetry-'));
      const opened = openDb(':memory:');
      const token = 'a'.repeat(64);
      const headers = { host: 'localhost', authorization: 'Bearer ' + token };
      const app = buildApp({ db: opened.db, token, home });
      const post = (path: string, payload: object) =>
        app.inject({ method: 'POST', url: '/api/factory/' + path, headers, payload });
      const response =
        engine === 'anthropic'
          ? {
              content: [{ text: 'respuesta privada' }],
              usage: {
                input_tokens: 100,
                output_tokens: 10,
                cache_read_input_tokens: 40,
                cache_creation_input_tokens: 2,
              },
            }
          : {
              choices: [{ message: { content: 'respuesta privada' } }],
              usage: {
                prompt_tokens: 100,
                completion_tokens: 10,
                prompt_tokens_details: { cached_tokens: 40 },
                cost: 0.07,
              },
            };
      const request = vi.fn(async () => Response.json({ ...response, model: 'resuelto' }));
      vi.stubGlobal('fetch', request);
      try {
        await post('key', { engine, key: 'clave-privada' });
        const steps = [{ ...step('a', 'Etiqueta privada', engine), model: 'alias' }];
        const created = await post('create', {
          mode: 'open',
          input: {
            project: home,
            goal: 'meta privada',
            criteria: '',
            flow: { name: 'Flujo', parallel: 1, steps },
          },
        });
        const { id, revision } = created.json();
        expect((await post('action', { id, revision, op: 'auto' })).statusCode).toBe(200);
        const snapshot = async () =>
          (await app.inject({ url: '/api/snapshot', headers })).json<Snapshot>();
        await expect.poll(async () => (await snapshot()).sessions[0]?.endedAt).toBeTruthy();
        const state = await snapshot();
        const urls = {
          openai: 'https://api.openai.com/v1/chat/completions',
          anthropic: 'https://api.anthropic.com/v1/messages',
          gemini: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
          openrouter: 'https://openrouter.ai/api/v1/chat/completions',
          groq: 'https://api.groq.com/openai/v1/chat/completions',
        };
        expect(request).toHaveBeenCalledWith(
          urls[engine],
          expect.objectContaining({
            redirect: 'error',
            headers: expect.objectContaining(
              engine === 'anthropic'
                ? { 'x-api-key': 'clave-privada', 'anthropic-version': '2023-06-01' }
                : { authorization: 'Bearer clave-privada' },
            ),
          }),
        );
        expect(JSON.stringify([state.sessions, state.events, state.agents])).not.toContain(
          'privada',
        );
        expect(state.sessions).toHaveLength(1);
        expect(state.sessions[0]).toMatchObject({
          provider: engine,
          model: 'resuelto',
          tokensIn: 100,
          tokensOut: 10,
          cacheRead: 40,
        });
        expect(state.events.find((e) => e.kind === 'usage')?.usage?.cacheWrite).toBe(
          engine === 'anthropic' ? 2 : 0,
        );
        expect(state.budget.todayUsd).toBe(engine === 'anthropic' ? 0 : 0.07);
      } finally {
        vi.unstubAllGlobals();
        await app.close();
        opened.close();
        rmSync(home, { recursive: true, force: true });
      }
    },
  );
});
