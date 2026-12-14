import { describe, expect, it } from 'vitest';
import { generateSampleEvents, NO_BUDGET, type Snapshot } from '@ai-office/shared';
import { layoutAgents } from './layout.js';
import {
  applyEvents,
  emptyState,
  fromSnapshot,
  latestSessionId,
  MAX_EVENTS,
  touchConversation,
} from './state.js';

const sample = generateSampleEvents();

describe('estado en vivo', () => {
  it('mantiene el proveedor y actualiza el modelo al recibir el resultado del ejecutor', () => {
    const start = {
      ...sample[0]!,
      source: 'executor' as const,
      provider: 'openrouter',
      kind: 'session.started' as const,
      model: 'alias',
    };
    const state = applyEvents(emptyState, [
      start,
      { ...start, kind: 'session.ended', model: 'resuelto', id: 'fin' },
    ]);
    expect(state.sessions[start.session]).toMatchObject({
      provider: 'openrouter',
      model: 'resuelto',
    });
  });

  it('construye sesión y agentes a partir de los eventos', () => {
    const state = applyEvents(emptyState, sample);
    const session = state.sessions['sample-session']!;
    expect(session.project).toBe('/proyectos/dex-staking');
    expect(session.tokensIn).toBe(4200 + 3100);
    expect(session.usd).toBeCloseTo(0.053);

    const agents = state.agents['sample-session']!;
    expect(Object.keys(agents).sort()).toEqual(
      ['a1c0ntr4', 'a7e57e12', 'a9da9901', 'aexp1015', 'main'].sort(),
    );
    expect(agents['a7e57e12']).toMatchObject({ parentId: 'a1c0ntr4', status: 'ended', errors: 1 });
    expect(agents['a1c0ntr4']).toMatchObject({ parentId: 'main', status: 'ended', steps: 4 });
    expect(agents['a1c0ntr4']!.lastSummary).toBe('Subagente dev-contratos terminado');
    // El consumo no cuenta como paso ni cambia el último resumen.
    expect(agents['a9da9901']!.lastSummary).toBe('Edit src/hooks/useStake.ts +21 −4');
    expect(agents['a9da9901']!.tokensOut).toBe(480);
  });

  it('marca la aprobación pendiente y la limpia al seguir trabajando', () => {
    const upToApproval = sample.filter(
      (e) => e.kind !== 'turn.ended' && e.kind !== 'task.completed',
    );
    expect(applyEvents(emptyState, upToApproval).sessions['sample-session']!.pendingApproval).toBe(
      true,
    );
    expect(applyEvents(emptyState, sample).sessions['sample-session']!.pendingApproval).toBe(false);
  });

  it('ignora eventos repetidos y ordena del más nuevo al más antiguo', () => {
    const once = applyEvents(emptyState, sample);
    const twice = applyEvents(once, sample.slice(0, 5));
    expect(twice).toBe(once);
    expect(once.events[0]!.ts >= once.events.at(-1)!.ts).toBe(true);
    expect(once.events).toHaveLength(sample.length);
  });

  it('limita los eventos guardados en memoria', () => {
    const many = generateSampleEvents({ count: MAX_EVENTS + 50, stepMs: 10 });
    expect(applyEvents(emptyState, many).events).toHaveLength(MAX_EVENTS);
  });

  it('al cerrar la sesión da por terminados todos sus agentes', () => {
    const ended = applyEvents(emptyState, [
      ...sample,
      { ...sample[0]!, id: 'fin', kind: 'session.ended', ts: '2026-12-12T15:00:00.000Z' },
    ]);
    const agents = Object.values(ended.agents['sample-session']!);
    expect(agents.every((a) => a.status === 'ended')).toBe(true);
    expect(ended.sessions['sample-session']!.endedAt).toBe('2026-12-12T15:00:00.000Z');
  });

  it('rehidrata un snapshot sin volver a sumar el consumo', () => {
    const events = [...sample].reverse();
    const snapshot: Snapshot = {
      sessions: [
        {
          id: 'sample-session',
          project: '/proyectos/dex-staking',
          provider: 'anthropic',
          model: 'claude-sonnet-5-5',
          startedAt: sample[0]!.ts,
          endedAt: null,
          lastEventAt: sample.at(-1)!.ts,
          tokensIn: 7300,
          tokensOut: 1090,
          cacheRead: 30000,
          usd: 0.053,
        },
      ],
      agents: [
        {
          sessionId: 'sample-session',
          id: 'a1c0ntr4',
          parentId: 'main',
          type: 'dev-contratos',
          role: 'dev-contratos',
          status: 'active',
          startedAt: sample[3]!.ts,
          endedAt: null,
          lastEventAt: sample[7]!.ts,
          tokensIn: 4200,
          tokensOut: 610,
          usd: 0.031,
        },
      ],
      events,
      roles: [],
      phases: [],
      tasks: [],
      control: { sessions: [], permissions: [] },
      budget: NO_BUDGET,
    };
    const state = fromSnapshot(snapshot);
    expect(state.sessions['sample-session']!.tokensIn).toBe(7300);
    expect(state.agents['sample-session']!['a1c0ntr4']).toMatchObject({
      tokensIn: 4200,
      status: 'active',
      lastSummary: 'Subagente dev-contratos terminado',
    });
    expect(latestSessionId(state)).toBe('sample-session');
  });
});

describe('disposición del mapa', () => {
  it('coloca cada agente en la columna de su profundidad', () => {
    const state = applyEvents(emptyState, sample);
    const placed = layoutAgents(Object.values(state.agents['sample-session']!));
    const depth = Object.fromEntries(placed.map((p) => [p.agent.id, p.depth]));
    expect(depth).toEqual({ main: 0, a1c0ntr4: 1, a9da9901: 1, a7e57e12: 2, aexp1015: 2 });
    const rows = placed.filter((p) => p.depth === 1).map((p) => [p.agent.id, p.row]);
    expect(rows).toEqual([
      ['a1c0ntr4', 0],
      ['a9da9901', 1],
    ]);
  });
});

describe('touchConversation', () => {
  it('cuenta los avisos de cada conversación por separado', () => {
    const once = touchConversation(emptyState, 'a');
    const twice = touchConversation(touchConversation(once, 'a'), 'b');
    expect(twice.conversationTicks).toEqual({ a: 2, b: 1 });
    expect(emptyState.conversationTicks).toEqual({});
  });
});
