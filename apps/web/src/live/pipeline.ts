import {
  DEFAULT_PHASES,
  DEFAULT_ROLE_AGENTS,
  DEFAULT_ROLES,
  evaluatePhase,
  isPhaseComplete,
  type AgentEvent,
  type Phase,
  type PhaseInput,
  type PhaseView,
  type Role,
  type RoleInput,
} from '@ai-office/shared';

/**
 * Versión local del pipeline para el modo demostración: las mismas reglas que el
 * servicio, aplicadas en memoria sobre los eventos de ejemplo.
 */

export function demoRoles(now = new Date()): Role[] {
  return DEFAULT_ROLES.map((role, position) => ({
    ...role,
    agent: DEFAULT_ROLE_AGENTS[role.id] ?? null,
    position,
    updatedAt: now.toISOString(),
  }));
}

const strip = (view: PhaseView): Phase => ({
  id: view.id,
  project: view.project,
  order: view.order,
  name: view.name,
  goal: view.goal,
  conditions: view.conditions,
  status: view.status,
  startedAt: view.startedAt,
  completedAt: view.completedAt,
  approvedAt: view.approvedAt,
  approvalRequestedAt: view.approvalRequestedAt,
});

export function evaluateAll(phases: Phase[], events: AgentEvent[]): PhaseView[] {
  return phases.map((p) => evaluatePhase(p, events));
}

/** Si ninguna fase del proyecto está activa, empieza la primera pendiente. */
function ensureActive(phases: Phase[], project: string, now: string): Phase[] {
  const own = phases.filter((p) => p.project === project).sort((a, b) => a.order - b.order);
  if (own.some((p) => p.status === 'active')) return phases;
  const next = own.find((p) => p.status === 'pending');
  if (!next) return phases;
  return phases.map((p) => (p.id === next.id ? { ...p, status: 'active', startedAt: now } : p));
}

/** Cierra las fases activas que cumplen sus condiciones y empieza las siguientes. */
export function advanceAll(views: PhaseView[], events: AgentEvent[], now: string): PhaseView[] {
  let phases = views.map(strip);
  for (let guard = 0; guard < 50; guard++) {
    const done = evaluateAll(phases, events).find(
      (v) => v.status === 'active' && isPhaseComplete(v),
    );
    if (!done) break;
    phases = phases.map((p) => (p.id === done.id ? { ...p, status: 'done', completedAt: now } : p));
    phases = ensureActive(phases, done.project, now);
  }
  return evaluateAll(phases, events);
}

let counter = 0;
const newId = () => `ph_demo_${Date.now()}_${counter++}`;

/** Operaciones del pipeline sobre fases en memoria. */
export const localPipeline = {
  createDefault(views: PhaseView[], project: string, now: string): Phase[] {
    if (views.some((p) => p.project === project)) return views.map(strip);
    let phases = views.map(strip);
    for (const input of DEFAULT_PHASES) phases = localPipeline.create(phases, project, input, now);
    return phases;
  },
  create(phases: Phase[], project: string, input: PhaseInput, now: string): Phase[] {
    const order = Math.max(-1, ...phases.filter((p) => p.project === project).map((p) => p.order));
    const phase: Phase = {
      ...input,
      id: newId(),
      project,
      order: order + 1,
      status: 'pending',
      startedAt: null,
      completedAt: null,
      approvedAt: null,
      approvalRequestedAt: null,
    };
    return ensureActive([...phases, phase], project, now);
  },
  update(phases: Phase[], id: string, input: PhaseInput): Phase[] {
    return phases.map((p) => (p.id === id ? { ...p, ...input } : p));
  },
  remove(phases: Phase[], id: string, now: string): Phase[] {
    const target = phases.find((p) => p.id === id);
    if (!target) return phases;
    return ensureActive(
      phases.filter((p) => p.id !== id),
      target.project,
      now,
    );
  },
  approve(phases: Phase[], id: string, now: string): Phase[] {
    return phases.map((p) =>
      p.id === id && p.approvedAt === null ? { ...p, approvedAt: now } : p,
    );
  },
  activate(phases: Phase[], id: string, now: string): Phase[] {
    const target = phases.find((p) => p.id === id);
    if (!target) return phases;
    return phases.map((p): Phase => {
      if (p.project !== target.project) return p;
      if (p.order < target.order) {
        return {
          ...p,
          status: 'done',
          startedAt: p.startedAt ?? now,
          completedAt: p.completedAt ?? now,
        };
      }
      const reset = { completedAt: null, approvedAt: null, approvalRequestedAt: null };
      if (p.id === id) return { ...p, ...reset, status: 'active', startedAt: now };
      return { ...p, ...reset, status: 'pending', startedAt: null };
    });
  },
  strip,
};

/** Operaciones de roles en memoria. */
export const localRoles = {
  create(roles: Role[], input: RoleInput, now: string): Role[] {
    if (roles.some((r) => r.id === input.id)) throw new Error(`Ya existe el rol ${input.id}`);
    const position = Math.max(-1, ...roles.map((r) => r.position)) + 1;
    return [...roles, { ...input, agent: null, position, updatedAt: now }];
  },
  update(roles: Role[], input: RoleInput, now: string): Role[] {
    return roles.map((r) => (r.id === input.id ? { ...r, ...input, updatedAt: now } : r));
  },
  assign(roles: Role[], id: string, agent: string | null, now: string): Role[] {
    return roles.map((r) => (r.id === id ? { ...r, agent, updatedAt: now } : r));
  },
  remove(roles: Role[], id: string): Role[] {
    return roles.filter((r) => r.id !== id);
  },
};
