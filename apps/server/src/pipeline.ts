import { randomUUID } from 'node:crypto';
import { and, asc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import {
  DEFAULT_PHASES,
  evaluatePhase,
  isPhaseComplete,
  type ExitCondition,
  type Phase,
  type PhaseInput,
  type PhaseStatus,
  type PhaseView,
} from '@ai-office/shared';
import type { Db } from './db/client.js';
import { events, phases } from './db/schema.js';
import { rowToEvent } from './store.js';

/**
 * Fases del pipeline por proyecto. Las condiciones se evalúan con los eventos guardados;
 * al cumplirse todas, la fase se cierra y empieza la siguiente. La aprobación solo avisa.
 */

type PhaseRow = typeof phases.$inferSelect;

function rowToPhase(row: PhaseRow): Phase {
  return {
    id: row.id,
    project: row.project,
    order: row.sortOrder,
    name: row.name,
    goal: row.goal,
    conditions: JSON.parse(row.conditions) as ExitCondition[],
    status: row.status as PhaseStatus,
    startedAt: row.startedAt,
    completedAt: row.completedAt,
    approvedAt: row.approvedAt,
    approvalRequestedAt: row.approvalRequestedAt,
  };
}

const byWorkspace = (workspace: string, project?: string) =>
  project === undefined
    ? eq(phases.workspaceId, workspace)
    : and(eq(phases.workspaceId, workspace), eq(phases.project, project));

export function listPhases(db: Db, workspace: string, project?: string): Phase[] {
  return db
    .select()
    .from(phases)
    .where(byWorkspace(workspace, project))
    .orderBy(asc(phases.project), asc(phases.sortOrder))
    .all()
    .map(rowToPhase);
}

export function getPhase(db: Db, workspace: string, id: string): Phase | undefined {
  const row = db
    .select()
    .from(phases)
    .where(and(eq(phases.workspaceId, workspace), eq(phases.id, id)))
    .get();
  return row ? rowToPhase(row) : undefined;
}

/** Proyectos que tienen pipeline. */
export function projectsWithPhases(db: Db, workspace: string): Set<string> {
  const rows = db
    .selectDistinct({ project: phases.project })
    .from(phases)
    .where(eq(phases.workspaceId, workspace))
    .all();
  return new Set(rows.map((r) => r.project));
}

const RELEVANT_KINDS = ['task.created', 'task.completed', 'tool.finished'];

function phaseEvents(db: Db, workspace: string, phase: Phase) {
  if (phase.startedAt === null) return [];
  const conditions = [
    eq(events.workspaceId, workspace),
    eq(events.project, phase.project),
    inArray(events.kind, RELEVANT_KINDS),
    gte(events.ts, phase.startedAt),
  ];
  if (phase.completedAt !== null) conditions.push(lte(events.ts, phase.completedAt));
  return db
    .select()
    .from(events)
    .where(and(...conditions))
    .all()
    .map(rowToEvent);
}

export function viewPhase(db: Db, workspace: string, phase: Phase): PhaseView {
  return evaluatePhase(phase, phaseEvents(db, workspace, phase));
}

export function listPhaseViews(db: Db, workspace: string, project?: string): PhaseView[] {
  return listPhases(db, workspace, project).map((p) => viewPhase(db, workspace, p));
}

export function activePhase(db: Db, workspace: string, project: string): Phase | undefined {
  return listPhases(db, workspace, project).find((p) => p.status === 'active');
}

function setPhase(db: Db, workspace: string, id: string, patch: Partial<PhaseRow>) {
  db.update(phases)
    .set(patch)
    .where(and(eq(phases.workspaceId, workspace), eq(phases.id, id)))
    .run();
}

/** Si ninguna fase está activa, empieza la primera pendiente tras las ya cumplidas. */
function ensureActive(db: Db, workspace: string, project: string, now: Date): void {
  const list = listPhases(db, workspace, project);
  if (list.some((p) => p.status === 'active')) return;
  const next = list.find((p) => p.status === 'pending');
  if (next) {
    setPhase(db, workspace, next.id, { status: 'active', startedAt: now.toISOString() });
  }
}

export function createPhase(
  db: Db,
  workspace: string,
  project: string,
  input: PhaseInput,
  now: Date,
): Phase {
  const max = db
    .select({ max: sql<number | null>`max(${phases.sortOrder})` })
    .from(phases)
    .where(byWorkspace(workspace, project))
    .get();
  const id = `ph_${randomUUID()}`;
  db.insert(phases)
    .values({
      workspaceId: workspace,
      id,
      project,
      sortOrder: (max?.max ?? -1) + 1,
      name: input.name,
      goal: input.goal,
      conditions: JSON.stringify(input.conditions),
      status: 'pending',
    })
    .run();
  ensureActive(db, workspace, project, now);
  return getPhase(db, workspace, id)!;
}

export function createDefaultPipeline(
  db: Db,
  workspace: string,
  project: string,
  now: Date,
): Phase[] {
  if (listPhases(db, workspace, project).length === 0) {
    db.transaction(() => {
      for (const input of DEFAULT_PHASES) createPhase(db, workspace, project, input, now);
    });
  }
  return listPhases(db, workspace, project);
}

export function updatePhase(
  db: Db,
  workspace: string,
  id: string,
  input: PhaseInput,
): Phase | undefined {
  if (!getPhase(db, workspace, id)) return undefined;
  setPhase(db, workspace, id, {
    name: input.name,
    goal: input.goal,
    conditions: JSON.stringify(input.conditions),
  });
  return getPhase(db, workspace, id);
}

export function deletePhase(db: Db, workspace: string, id: string, now: Date): Phase | undefined {
  const phase = getPhase(db, workspace, id);
  if (!phase) return undefined;
  db.delete(phases)
    .where(and(eq(phases.workspaceId, workspace), eq(phases.id, id)))
    .run();
  ensureActive(db, workspace, phase.project, now);
  return phase;
}

/** Marca una fase como la actual: las anteriores quedan cumplidas y las siguientes pendientes. */
export function activatePhase(db: Db, workspace: string, id: string, now: Date): Phase | undefined {
  const target = getPhase(db, workspace, id);
  if (!target) return undefined;
  const iso = now.toISOString();
  db.transaction(() => {
    for (const p of listPhases(db, workspace, target.project)) {
      if (p.order < target.order) {
        setPhase(db, workspace, p.id, {
          status: 'done',
          startedAt: p.startedAt ?? iso,
          completedAt: p.completedAt ?? iso,
        });
      } else if (p.id === target.id) {
        setPhase(db, workspace, p.id, {
          status: 'active',
          startedAt: iso,
          completedAt: null,
          approvedAt: null,
          approvalRequestedAt: null,
        });
      } else {
        setPhase(db, workspace, p.id, {
          status: 'pending',
          startedAt: null,
          completedAt: null,
          approvedAt: null,
          approvalRequestedAt: null,
        });
      }
    }
  });
  return getPhase(db, workspace, id);
}

export function approvePhase(db: Db, workspace: string, id: string, now: Date): Phase | undefined {
  const phase = getPhase(db, workspace, id);
  if (!phase) return undefined;
  if (phase.approvedAt === null) {
    setPhase(db, workspace, id, { approvedAt: now.toISOString() });
  }
  return getPhase(db, workspace, id);
}

export interface AdvanceResult {
  changed: boolean;
  /** Fases que acaban de quedar a la espera de aprobación (se avisa una sola vez). */
  awaitingApproval: PhaseView[];
}

/**
 * Evalúa la fase activa del proyecto: si se cumplen sus condiciones la cierra y empieza
 * la siguiente. Nunca bloquea nada; solo cambia el estado del pipeline.
 */
export function advancePipeline(
  db: Db,
  workspace: string,
  project: string,
  now: Date,
): AdvanceResult {
  const iso = now.toISOString();
  const result: AdvanceResult = { changed: false, awaitingApproval: [] };
  for (let guard = 0; guard < 50; guard++) {
    const active = activePhase(db, workspace, project);
    if (!active) break;
    const view = viewPhase(db, workspace, active);
    if (isPhaseComplete(view)) {
      setPhase(db, workspace, active.id, { status: 'done', completedAt: iso });
      ensureActive(db, workspace, project, now);
      result.changed = true;
      continue;
    }
    if (view.awaitingApproval && active.approvalRequestedAt === null) {
      setPhase(db, workspace, active.id, { approvalRequestedAt: iso });
      result.awaitingApproval.push({ ...view, approvalRequestedAt: iso });
      result.changed = true;
    }
    break;
  }
  return result;
}
