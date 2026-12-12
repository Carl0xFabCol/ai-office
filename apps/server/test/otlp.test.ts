import { describe, expect, it } from 'vitest';
import { agentEventSchema } from '@ai-office/shared';
import { otlpLogsToEvents } from '../src/adapters/claude-code/otlp.js';
import { otlpLogs } from './fixtures/hooks.js';

const ctx = {
  workspace: 'local',
  now: () => new Date('2026-12-12T14:00:00.000Z'),
  projectForSession: (id: string) => (id === 'ses-1' ? '/Users/dev/dex-staking' : undefined),
};

describe('otlpLogsToEvents', () => {
  const events = otlpLogsToEvents(otlpLogs, ctx);

  it('convierte api_request en eventos de consumo e ignora el resto', () => {
    expect(events.map((e) => e.kind)).toEqual(['usage', 'usage', 'error']);
    for (const e of events) expect(agentEventSchema.safeParse(e).success).toBe(true);
  });

  it('lee tokens, coste y modelo', () => {
    expect(events[0]).toMatchObject({
      ts: '2026-12-12T14:42:05.120Z',
      project: '/Users/dev/dex-staking',
      model: 'claude-opus-5-5',
      usage: { in: 1200, out: 340, cacheRead: 18000, cacheWrite: 500, usd: 0.0425 },
      durationMs: 3100,
      agent: { id: null },
    });
  });

  it('atribuye el consumo al subagente', () => {
    expect(events[1]?.agent).toEqual({
      id: 'agent-abc',
      parent: null,
      type: 'Explore',
      role: null,
    });
  });

  it('no copia el mensaje de error', () => {
    expect(events[2]?.summary).toBe('Error de API (HTTP 529)');
    expect(JSON.stringify(events)).not.toContain('secreto');
  });

  it('tolera cuerpos vacíos o extraños', () => {
    expect(otlpLogsToEvents({}, ctx)).toEqual([]);
    expect(otlpLogsToEvents(null, ctx)).toEqual([]);
  });
});
