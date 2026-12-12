import { z } from 'zod';
import type { AgentEvent } from './events.js';

/**
 * Pipeline de un proyecto: fases ordenadas, cada una con un objetivo y condiciones
 * de salida que se evalúan a partir de los eventos. Las aprobaciones solo avisan:
 * nunca bloquean herramientas de los agentes.
 */

export const CONDITION_TYPES = ['tasks-completed', 'tests-pass', 'approval'] as const;
export type ConditionType = (typeof CONDITION_TYPES)[number];

export const exitConditionSchema = z.object({ type: z.enum(CONDITION_TYPES) });
export type ExitCondition = z.infer<typeof exitConditionSchema>;

export const CONDITION_LABELS: Record<ConditionType, string> = {
  'tasks-completed': 'Tareas completadas',
  'tests-pass': 'Las pruebas pasan',
  approval: 'Aprobación',
};

export const PHASE_STATUSES = ['pending', 'active', 'done'] as const;
export type PhaseStatus = (typeof PHASE_STATUSES)[number];

export const phaseInputSchema = z.object({
  name: z.string().trim().min(1).max(60),
  goal: z.string().trim().max(500),
  conditions: z
    .array(exitConditionSchema)
    .max(CONDITION_TYPES.length)
    .refine((list) => new Set(list.map((c) => c.type)).size === list.length, {
      message: 'Condiciones repetidas',
    }),
});
export type PhaseInput = z.infer<typeof phaseInputSchema>;

export interface Phase extends PhaseInput {
  id: string;
  project: string;
  order: number;
  status: PhaseStatus;
  startedAt: string | null;
  completedAt: string | null;
  approvedAt: string | null;
  /** Cuándo se avisó de que la fase espera aprobación (una sola vez por fase). */
  approvalRequestedAt: string | null;
}

export interface ConditionProgress {
  type: ConditionType;
  met: boolean;
  detail: string;
}

export interface PhaseView extends Phase {
  progress: ConditionProgress[];
  /** Se cumplen todas las condiciones salvo la aprobación, que falta. */
  awaitingApproval: boolean;
}

/** Plantilla para un proyecto sin pipeline. */
export const DEFAULT_PHASES: PhaseInput[] = [
  {
    name: 'Descubrimiento',
    goal: 'Entender el problema, los usuarios y las restricciones; acordar el alcance.',
    conditions: [{ type: 'tasks-completed' }, { type: 'approval' }],
  },
  {
    name: 'Arquitectura',
    goal: 'Diseñar contratos, interfaces y flujo de datos; documentar las decisiones.',
    conditions: [{ type: 'tasks-completed' }, { type: 'approval' }],
  },
  {
    name: 'Implementación',
    goal: 'Implementar contratos y dApp con pruebas para cada cambio.',
    conditions: [{ type: 'tasks-completed' }, { type: 'tests-pass' }],
  },
  {
    name: 'Auditoría',
    goal: 'Revisar la seguridad y corregir los hallazgos críticos y altos.',
    conditions: [{ type: 'tasks-completed' }, { type: 'tests-pass' }, { type: 'approval' }],
  },
  {
    name: 'Despliegue',
    goal: 'Desplegar y verificar en testnet; preparar mainnet.',
    conditions: [{ type: 'tasks-completed' }, { type: 'approval' }],
  },
];

// Tareas ---------------------------------------------------------------------------

export interface TaskSummary {
  /** Sesión y asunto: los hooks de tareas no comparten otro identificador estable. */
  id: string;
  session: string;
  project: string;
  subject: string;
  agentId: string | null;
  agentType: string | null;
  role: string | null;
  status: 'open' | 'done';
  createdAt: string;
  completedAt: string | null;
}

type TaskEvent = Pick<
  AgentEvent,
  'ts' | 'kind' | 'summary' | 'session' | 'project' | 'agent' | 'status'
>;

const TASK_PREFIX = /^Tarea (creada|completada):\s*/;

export function taskSubject(summary: string): string {
  return summary.replace(TASK_PREFIX, '').trim() || 'Sin título';
}

const taskKey = (session: string, subject: string) => `${session}:${subject}`;

/**
 * Aplica un evento de tarea a la lista. Devuelve la misma lista si no cambia.
 * Con `orphans: false` se ignoran las tareas completadas cuya creación no se vio.
 */
export function applyTaskEvent(
  tasks: TaskSummary[],
  event: TaskEvent,
  orphans = true,
): TaskSummary[] {
  if (event.kind !== 'task.created' && event.kind !== 'task.completed') return tasks;
  const subject = taskSubject(event.summary);
  const id = taskKey(event.session, subject);
  const index = tasks.findIndex((t) => t.id === id && t.status === 'open');
  if (event.kind === 'task.created') {
    if (tasks.some((t) => t.id === id && t.createdAt === event.ts)) return tasks;
    return [
      ...tasks,
      {
        id,
        session: event.session,
        project: event.project,
        subject,
        agentId: event.agent.id,
        agentType: event.agent.type,
        role: event.agent.role,
        status: 'open',
        createdAt: event.ts,
        completedAt: null,
      },
    ];
  }
  if (index >= 0) {
    const next = [...tasks];
    next[index] = { ...tasks[index]!, status: 'done', completedAt: event.ts };
    return next;
  }
  // Completada sin haberla visto crear (p. ej. antes de instalar los hooks).
  if (!orphans) return tasks;
  if (tasks.some((t) => t.id === id && t.completedAt === event.ts)) return tasks;
  return [
    ...tasks,
    {
      id,
      session: event.session,
      project: event.project,
      subject,
      agentId: event.agent.id,
      agentType: event.agent.type,
      role: event.agent.role,
      status: 'done',
      createdAt: event.ts,
      completedAt: event.ts,
    },
  ];
}

/** Construye las tareas a partir de eventos en orden cronológico. */
export function buildTasks(events: TaskEvent[], orphans = true): TaskSummary[] {
  const sorted = [...events].sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));
  return sorted.reduce<TaskSummary[]>((tasks, event) => applyTaskEvent(tasks, event, orphans), []);
}

/** Fase en la que estaba el proyecto en un instante dado. */
export function phaseAt<P extends Phase>(phases: P[], project: string, ts: string): P | null {
  const own = phases
    .filter((p) => p.project === project && p.startedAt !== null && p.startedAt <= ts)
    .sort((a, b) => (a.startedAt! < b.startedAt! ? 1 : -1));
  const phase = own[0];
  if (!phase) return null;
  return phase.completedAt === null || ts <= phase.completedAt ? phase : null;
}

// Evaluación -----------------------------------------------------------------------

const TEST_RUN = /\b(tests?|pruebas|vitest|jest|pytest|mocha)\b/i;

/** Un paso que ejecuta pruebas, reconocido por su resumen. */
export function isTestRun(event: Pick<AgentEvent, 'kind' | 'summary'>): boolean {
  return (
    event.kind === 'tool.finished' &&
    /^(Bash|PowerShell)\b/.test(event.summary) &&
    TEST_RUN.test(event.summary)
  );
}

type PhaseEvent = TaskEvent;

/**
 * Evalúa las condiciones de salida de una fase con los eventos de su proyecto.
 * Solo cuentan los eventos posteriores al inicio de la fase.
 */
export function evaluatePhase(phase: Phase, events: PhaseEvent[]): PhaseView {
  const start = phase.startedAt;
  const end = phase.completedAt;
  const inPhase =
    start === null
      ? []
      : events.filter(
          (e) => e.project === phase.project && e.ts >= start && (end === null || e.ts <= end),
        );
  // Solo cuentan las tareas creadas durante la fase.
  const tasks = buildTasks(inPhase, false);
  const lastTest = inPhase
    .filter(isTestRun)
    .sort((a, b) => (a.ts < b.ts ? 1 : -1))
    .at(0);

  const progress = phase.conditions.map((condition): ConditionProgress => {
    switch (condition.type) {
      case 'tasks-completed': {
        const done = tasks.filter((t) => t.status === 'done').length;
        return {
          type: condition.type,
          met: tasks.length > 0 && done === tasks.length,
          detail: tasks.length === 0 ? 'Sin tareas todavía' : `${done} de ${tasks.length}`,
        };
      }
      case 'tests-pass':
        return {
          type: condition.type,
          met: lastTest?.status === 'ok',
          detail: !lastTest
            ? 'Sin ejecuciones de pruebas'
            : lastTest.status === 'ok'
              ? 'La última ejecución pasa'
              : 'La última ejecución falla',
        };
      case 'approval':
        return {
          type: condition.type,
          met: phase.approvedAt !== null,
          detail: phase.approvedAt !== null ? 'Aprobada' : 'Pendiente de aprobar',
        };
    }
  });

  const others = progress.filter((p) => p.type !== 'approval');
  const approval = progress.find((p) => p.type === 'approval');
  const awaitingApproval =
    phase.status === 'active' &&
    approval !== undefined &&
    !approval.met &&
    others.every((p) => p.met);
  return { ...phase, progress, awaitingApproval };
}

/** Una fase activa está cumplida si todas sus condiciones se cumplen (y tiene alguna). */
export function isPhaseComplete(view: PhaseView): boolean {
  return view.progress.length > 0 && view.progress.every((p) => p.met);
}
