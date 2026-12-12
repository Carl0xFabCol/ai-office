import type { BudgetStatus } from './budget.js';
import type { ControlState } from './control.js';
import type { AgentEvent } from './events.js';
import type { PhaseView, TaskSummary } from './pipeline.js';
import type { Role } from './roles.js';

/** Resumen de una sesión con su consumo acumulado. */
export interface SessionSummary {
  id: string;
  project: string;
  provider: string;
  model: string | null;
  startedAt: string;
  endedAt: string | null;
  lastEventAt: string;
  tokensIn: number;
  tokensOut: number;
  cacheRead: number;
  usd: number;
}

/** Un agente de una sesión. El agente principal usa el id `main`. */
export interface AgentSummary {
  sessionId: string;
  id: string;
  parentId: string | null;
  type: string | null;
  role: string | null;
  status: 'active' | 'ended';
  startedAt: string;
  endedAt: string | null;
  lastEventAt: string;
  tokensIn: number;
  tokensOut: number;
  usd: number;
}

/** Estado inicial que el servicio envía al conectar. */
export interface Snapshot {
  sessions: SessionSummary[];
  agents: AgentSummary[];
  /** Eventos recientes, del más nuevo al más antiguo. */
  events: AgentEvent[];
  roles: Role[];
  /** Fases de todos los proyectos con su progreso. */
  phases: PhaseView[];
  tasks: TaskSummary[];
  /** Sesiones lanzadas desde el panel y permisos pendientes. */
  control: ControlState;
  budget: BudgetStatus;
}

/** Mensajes del canal en vivo (`/api/live`). */
export type LiveMessage =
  | { type: 'snapshot'; snapshot: Snapshot }
  | { type: 'events'; events: AgentEvent[] }
  | { type: 'roles'; roles: Role[] }
  | { type: 'phases'; phases: PhaseView[] }
  | { type: 'control'; control: ControlState }
  | { type: 'budget'; budget: BudgetStatus }
  /** La conversación de una sesión ha cambiado en el disco: hay que releerla. */
  | { type: 'conversation'; session: string };

export const MAIN_AGENT_ID = 'main';
