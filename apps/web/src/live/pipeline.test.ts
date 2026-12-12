import { describe, expect, it } from 'vitest';
import { generateSampleEvents, type AgentEvent } from '@ai-office/shared';
import { advanceAll, localPipeline, localRoles } from './pipeline.js';
import { applyEvents, emptyState, knownProjects, projectPhases } from './state.js';
import { applyDemoEvent, DEMO_PROJECT, demoState } from './useLive.js';

const START = new Date('2026-12-12T14:00:00.000Z');
const events = generateSampleEvents({
  start: new Date(START.getTime() + 1000),
  project: DEMO_PROJECT,
});

function playDemo(): ReturnType<typeof demoState> {
  return events.reduce(applyDemoEvent, demoState(START));
}

describe('demostración del pipeline', () => {
  it('empieza con los roles por defecto y la fase de Implementación en curso', () => {
    const state = demoState(START);
    expect(state.roles).toHaveLength(7);
    const phases = projectPhases(state, DEMO_PROJECT);
    expect(phases.map((p) => p.status)).toEqual(['done', 'done', 'active', 'pending', 'pending']);
    expect(knownProjects(state)).toEqual([DEMO_PROJECT]);
  });

  it('al terminar el guion la fase espera aprobación y al aprobar avanza', () => {
    const state = playDemo();
    const implementation = projectPhases(state, DEMO_PROJECT)[2]!;
    expect(implementation.awaitingApproval).toBe(true);

    const now = '2026-12-12T15:00:00.000Z';
    const approved = localPipeline.approve(
      state.phases.map(localPipeline.strip),
      implementation.id,
      now,
    );
    const next = advanceAll(
      approved.map((p) => ({ ...p, progress: [], awaitingApproval: false })),
      state.events,
      now,
    );
    expect(next.map((p) => p.status)).toEqual(['done', 'done', 'done', 'active', 'pending']);
  });

  it('construye las tareas con su rol', () => {
    const state = playDemo();
    expect(state.tasks.map((t) => [t.subject, t.status, t.role])).toEqual([
      ['Corregir claimRewards', 'done', 'coordinador'],
      ['Eventos de recompensa', 'done', 'coordinador'],
    ]);
  });
});

describe('avisos del pipeline', () => {
  it('no se confunden con un permiso pendiente de Claude Code', () => {
    const notice: AgentEvent = {
      ...events[0]!,
      id: 'aviso',
      source: 'pipeline',
      kind: 'approval.requested',
      status: 'pending',
      summary: 'Fase Implementación lista: falta tu aprobación',
    };
    const state = applyEvents(emptyState, [events[0]!, notice]);
    expect(state.sessions[events[0]!.session]!.pendingApproval).toBe(false);
  });
});

describe('operaciones locales', () => {
  it('crea el pipeline por defecto una vez, reactiva y elimina fases', () => {
    const now = START.toISOString();
    let phases = localPipeline.createDefault([], '/p', now);
    expect(phases.map((p) => p.status)).toEqual([
      'active',
      'pending',
      'pending',
      'pending',
      'pending',
    ]);
    phases = localPipeline.activate(phases, phases[3]!.id, now);
    expect(phases.map((p) => p.status)).toEqual(['done', 'done', 'done', 'active', 'pending']);
    phases = localPipeline.remove(phases, phases[3]!.id, now);
    expect(phases.map((p) => p.status)).toEqual(['done', 'done', 'done', 'active']);
  });

  it('gestiona roles en memoria', () => {
    const now = START.toISOString();
    const roles = localRoles.create(
      demoState(START).roles,
      {
        id: 'ux',
        name: 'UX',
        description: 'Diseño',
        tools: null,
        model: null,
        instructions: '',
      },
      now,
    );
    expect(roles.at(-1)).toMatchObject({ id: 'ux', position: 7 });
    expect(() => localRoles.create(roles, roles[0]!, now)).toThrow();
    expect(localRoles.remove(roles, 'ux')).toHaveLength(7);
  });
});
