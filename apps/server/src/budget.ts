import { and, eq, gte, inArray, sql } from 'drizzle-orm';
import type { BudgetLimits, BudgetStatus } from '@ai-office/shared';
import type { Db } from './db/client.js';
import { events, preferences, sessions } from './db/schema.js';

/**
 * Límites de gasto guardados en `preferences` y su estado a partir de los eventos de
 * consumo. Solo sirven para avisar: nada en el servicio se detiene por superarlos.
 */

const DAILY = 'budgetDailyUsd';
const SESSION = 'budgetSessionUsd';

function readNumber(db: Db, workspace: string, key: string): number | null {
  const row = db
    .select({ value: preferences.value })
    .from(preferences)
    .where(and(eq(preferences.workspaceId, workspace), eq(preferences.key, key)))
    .get();
  const value = row ? Number(row.value) : NaN;
  return Number.isFinite(value) && value > 0 ? value : null;
}

function writeNumber(db: Db, workspace: string, key: string, value: number | null, now: Date) {
  if (value === null) {
    db.delete(preferences)
      .where(and(eq(preferences.workspaceId, workspace), eq(preferences.key, key)))
      .run();
    return;
  }
  db.insert(preferences)
    .values({ workspaceId: workspace, key, value: String(value), updatedAt: now.toISOString() })
    .onConflictDoUpdate({
      target: [preferences.workspaceId, preferences.key],
      set: { value: String(value), updatedAt: now.toISOString() },
    })
    .run();
}

export function getBudgetLimits(db: Db, workspace: string): BudgetLimits {
  return {
    dailyUsd: readNumber(db, workspace, DAILY),
    sessionUsd: readNumber(db, workspace, SESSION),
  };
}

export function setBudgetLimits(db: Db, workspace: string, limits: BudgetLimits, now: Date) {
  db.transaction(() => {
    writeNumber(db, workspace, DAILY, limits.dailyUsd, now);
    writeNumber(db, workspace, SESSION, limits.sessionUsd, now);
  });
  return getBudgetLimits(db, workspace);
}

/** Medianoche local del día de `now`, y ese día como AAAA-MM-DD. */
export function localDay(now: Date): { start: string; day: string } {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    start: start.toISOString(),
    day: `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`,
  };
}

export function budgetStatus(db: Db, workspace: string, now: Date): BudgetStatus {
  const limits = getBudgetLimits(db, workspace);
  const { start, day } = localDay(now);
  const today = db
    .select({ usd: sql<number>`coalesce(sum(${events.usd}), 0)` })
    .from(events)
    .where(and(eq(events.workspaceId, workspace), gte(events.ts, start)))
    .get();
  const todayUsd = today?.usd ?? 0;

  let sessionsOver: BudgetStatus['sessionsOver'] = [];
  if (limits.sessionUsd !== null) {
    const active = db
      .selectDistinct({ id: events.sessionId })
      .from(events)
      .where(and(eq(events.workspaceId, workspace), gte(events.ts, start)))
      .all()
      .map((r) => r.id);
    if (active.length > 0) {
      const totals = db
        .select({
          id: events.sessionId,
          usd: sql<number>`coalesce(sum(${events.usd}), 0)`.as('session_usd'),
        })
        .from(events)
        .where(and(eq(events.workspaceId, workspace), inArray(events.sessionId, active)))
        .groupBy(events.sessionId)
        .all();
      const projects = new Map(
        db
          .select({ id: sessions.id, project: sessions.project })
          .from(sessions)
          .where(and(eq(sessions.workspaceId, workspace), inArray(sessions.id, active)))
          .all()
          .map((s) => [s.id, s.project]),
      );
      sessionsOver = totals
        .filter((t) => t.usd > limits.sessionUsd!)
        .map((t) => ({ id: t.id, project: projects.get(t.id) ?? 'desconocido', usd: t.usd }))
        .sort((a, b) => b.usd - a.usd);
    }
  }

  return {
    limits,
    day,
    todayUsd,
    dailyExceeded: limits.dailyUsd !== null && todayUsd > limits.dailyUsd,
    sessionsOver,
  };
}
