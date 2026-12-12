import { describe, expect, it } from 'vitest';
import {
  buildTasks,
  DEFAULT_PHASES,
  DEFAULT_ROLES,
  evaluatePhase,
  generateSampleEvents,
  isPhaseComplete,
  isTestRun,
  phaseAt,
  phaseInputSchema,
  roleInputSchema,
  samplePhases,
  type AgentEvent,
  type Phase,
} from './index.js';

const START = new Date('2026-12-12T14:00:00.000Z');
const events = generateSampleEvents({ start: START });

function phase(overrides: Partial<Phase> = {}): Phase {
  return {
    id: 'ph_1',
    project: '/proyectos/dex-staking',
    order: 0,
    name: 'Implementación',
    goal: '',
    conditions: [{ type: 'tasks-completed' }, { type: 'tests-pass' }, { type: 'approval' }],
    status: 'active',
    startedAt: START.toISOString(),
    completedAt: null,
    approvedAt: null,
    approvalRequestedAt: null,
    ...overrides,
  };
}

describe('roles por defecto', () => {
  it('son siete y válidos, con ids únicos', () => {
    expect(DEFAULT_ROLES).toHaveLength(7);
    for (const role of DEFAULT_ROLES) expect(() => roleInputSchema.parse(role)).not.toThrow();
    expect(new Set(DEFAULT_ROLES.map((r) => r.id)).size).toBe(7);
  });

  it('rechaza ids que no sirven como nombre de archivo', () => {
    const base = DEFAULT_ROLES[0]!;
    for (const id of ['../x', 'Con Mayúsculas', '', 'a/b']) {
      expect(roleInputSchema.safeParse({ ...base, id }).success).toBe(false);
    }
  });
});

describe('fases', () => {
  it('la plantilla es válida', () => {
    for (const p of DEFAULT_PHASES) expect(() => phaseInputSchema.parse(p)).not.toThrow();
  });

  it('rechaza condiciones repetidas', () => {
    const result = phaseInputSchema.safeParse({
      name: 'x',
      goal: '',
      conditions: [{ type: 'approval' }, { type: 'approval' }],
    });
    expect(result.success).toBe(false);
  });
});

describe('buildTasks', () => {
  it('empareja creación y finalización por sesión y asunto', () => {
    const tasks = buildTasks(events);
    const fix = tasks.find((t) => t.subject === 'Corregir claimRewards');
    expect(fix).toMatchObject({ status: 'done', role: 'coordinador' });
    expect(tasks.find((t) => t.subject === 'Eventos de recompensa')?.status).toBe('done');
  });

  it('deja abiertas las tareas sin completar', () => {
    const created = events.filter((e) => e.kind === 'task.created');
    expect(buildTasks(created).every((t) => t.status === 'open')).toBe(true);
  });
});

describe('isTestRun', () => {
  it('reconoce ejecuciones de pruebas por el resumen', () => {
    expect(isTestRun({ kind: 'tool.finished', summary: 'Bash: forge test, 45 pasan' })).toBe(true);
    expect(isTestRun({ kind: 'tool.finished', summary: 'Bash (pruebas): pnpm' })).toBe(true);
    expect(isTestRun({ kind: 'tool.finished', summary: 'Read test/a.ts' })).toBe(false);
    expect(isTestRun({ kind: 'tool.started', summary: 'Bash: forge test' })).toBe(false);
  });
});

describe('evaluatePhase', () => {
  it('con el guion completo solo falta la aprobación', () => {
    const view = evaluatePhase(phase(), events);
    expect(view.progress.map((p) => p.met)).toEqual([true, true, false]);
    expect(view.awaitingApproval).toBe(true);
    expect(isPhaseComplete(view)).toBe(false);
    expect(isPhaseComplete(evaluatePhase(phase({ approvedAt: START.toISOString() }), events))).toBe(
      true,
    );
  });

  it('a mitad del guion las pruebas fallan y quedan tareas abiertas', () => {
    const half = events.slice(0, 12);
    const view = evaluatePhase(phase(), half);
    expect(view.progress[0]).toMatchObject({ met: false, detail: '0 de 2' });
    expect(view.progress[1]).toMatchObject({ met: false, detail: 'La última ejecución falla' });
    expect(view.awaitingApproval).toBe(false);
  });

  it('ignora eventos anteriores a la fase y de otros proyectos', () => {
    const later = phase({ startedAt: '2027-01-01T00:00:00.000Z' });
    expect(evaluatePhase(later, events).progress[0]?.detail).toBe('Sin tareas todavía');
    const other: AgentEvent[] = events.map((e) => ({ ...e, project: '/otro' }));
    expect(evaluatePhase(phase(), other).progress[1]?.met).toBe(false);
  });

  it('una fase sin condiciones no se cierra sola', () => {
    expect(isPhaseComplete(evaluatePhase(phase({ conditions: [] }), events))).toBe(false);
  });
});

describe('phaseAt y samplePhases', () => {
  it('sitúa cada instante en su fase', () => {
    const phases = samplePhases({ start: START });
    expect(phaseAt(phases, '/proyectos/dex-staking', START.toISOString())?.name).toBe(
      'Implementación',
    );
    expect(
      phaseAt(phases, '/proyectos/dex-staking', new Date(START.getTime() - 3_600_000).toISOString())
        ?.name,
    ).toBe('Arquitectura');
    expect(phaseAt(phases, '/otro', START.toISOString())).toBeNull();
  });
});
