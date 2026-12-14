import { and, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import {
  agentEventSchema,
  buildTasks,
  type AgentEvent,
  type AgentSummary,
  type SessionSummary,
  type Snapshot,
  type TaskSummary,
} from '@ai-office/shared';
import type { Db } from './db/client.js';
import { agents, events, sessions } from './db/schema.js';

const MAIN_AGENT = 'main';

/**
 * Guarda eventos ya normalizados y mantiene al día las tablas de sesiones y agentes.
 * Valida cada evento con el esquema común antes de escribir. Devuelve cuántos eran nuevos.
 */
export function storeEvents(db: Db, input: AgentEvent[]): number {
  const valid = input.map((event) => agentEventSchema.parse(event));
  let inserted = 0;
  db.transaction((tx) => {
    for (const e of valid) {
      const result = tx
        .insert(events)
        .values({
          workspaceId: e.workspace,
          id: e.id,
          ts: e.ts,
          source: e.source,
          provider: e.provider,
          project: e.project,
          sessionId: e.session,
          agentId: e.agent.id,
          agentParent: e.agent.parent,
          agentType: e.agent.type,
          agentRole: e.agent.role,
          kind: e.kind,
          summary: e.summary,
          status: e.status,
          tokensIn: e.usage?.in ?? null,
          tokensOut: e.usage?.out ?? null,
          cacheRead: e.usage?.cacheRead ?? null,
          cacheWrite: e.usage?.cacheWrite ?? null,
          usd: e.usage?.usd ?? null,
          durationMs: e.durationMs,
          model: e.model,
        })
        .onConflictDoNothing()
        .run();
      inserted += result.changes;

      const knownProject = e.project !== 'desconocido';
      tx.insert(sessions)
        .values({
          workspaceId: e.workspace,
          id: e.session,
          project: e.project,
          provider: e.provider,
          model: e.model,
          startedAt: e.ts,
          endedAt: e.kind === 'session.ended' ? e.ts : null,
          lastEventAt: e.ts,
        })
        .onConflictDoUpdate({
          target: [sessions.workspaceId, sessions.id],
          set: {
            lastEventAt: sql`max(${sessions.lastEventAt}, ${e.ts})`,
            ...(knownProject ? { project: e.project } : {}),
            ...((e.kind === 'session.started' || e.source === 'executor') && e.model
              ? { model: e.model }
              : {}),
            ...(e.kind === 'session.started' ? { endedAt: null } : {}),
            ...(e.kind === 'session.ended' ? { endedAt: e.ts } : {}),
          },
        })
        .run();

      const agentId = e.agent.id ?? MAIN_AGENT;
      const ended =
        e.kind === 'agent.ended' || (agentId === MAIN_AGENT && e.kind === 'session.ended');
      tx.insert(agents)
        .values({
          workspaceId: e.workspace,
          sessionId: e.session,
          id: agentId,
          parentId: e.agent.parent,
          type: e.agent.type,
          role: e.agent.role,
          status: ended ? 'ended' : 'active',
          startedAt: e.ts,
          endedAt: ended ? e.ts : null,
          lastEventAt: e.ts,
        })
        .onConflictDoUpdate({
          target: [agents.workspaceId, agents.sessionId, agents.id],
          set: {
            lastEventAt: sql`max(${agents.lastEventAt}, ${e.ts})`,
            ...(e.agent.parent ? { parentId: e.agent.parent } : {}),
            ...(e.agent.type ? { type: e.agent.type } : {}),
            ...(e.agent.role ? { role: e.agent.role } : {}),
            ...(ended ? { status: 'ended', endedAt: e.ts } : {}),
            ...(e.kind === 'agent.started' ? { status: 'active', endedAt: null } : {}),
          },
        })
        .run();
    }
  });
  return inserted;
}

export function projectForSession(
  db: Db,
  workspace: string,
  sessionId: string,
): string | undefined {
  const row = db
    .select({ project: sessions.project })
    .from(sessions)
    .where(and(eq(sessions.workspaceId, workspace), eq(sessions.id, sessionId)))
    .get();
  return row && row.project !== 'desconocido' ? row.project : undefined;
}

export function listSessions(db: Db, workspace: string, limit = 50): SessionSummary[] {
  const totals = db
    .select({
      sessionId: events.sessionId,
      tokensIn: sql<number>`coalesce(sum(${events.tokensIn}), 0)`.as('total_tokens_in'),
      tokensOut: sql<number>`coalesce(sum(${events.tokensOut}), 0)`.as('total_tokens_out'),
      cacheRead: sql<number>`coalesce(sum(${events.cacheRead}), 0)`.as('total_cache_read'),
      usd: sql<number>`coalesce(sum(${events.usd}), 0)`.as('total_usd'),
    })
    .from(events)
    .where(eq(events.workspaceId, workspace))
    .groupBy(events.sessionId)
    .as('totals');

  return db
    .select({
      id: sessions.id,
      project: sessions.project,
      provider: sessions.provider,
      model: sessions.model,
      startedAt: sessions.startedAt,
      endedAt: sessions.endedAt,
      lastEventAt: sessions.lastEventAt,
      tokensIn: sql<number>`coalesce(${totals.tokensIn}, 0)`,
      tokensOut: sql<number>`coalesce(${totals.tokensOut}, 0)`,
      cacheRead: sql<number>`coalesce(${totals.cacheRead}, 0)`,
      usd: sql<number>`coalesce(${totals.usd}, 0)`,
    })
    .from(sessions)
    .leftJoin(totals, eq(totals.sessionId, sessions.id))
    .where(eq(sessions.workspaceId, workspace))
    .orderBy(desc(sessions.lastEventAt))
    .limit(limit)
    .all();
}

export function listAgents(db: Db, workspace: string, sessionId: string) {
  return db
    .select()
    .from(agents)
    .where(and(eq(agents.workspaceId, workspace), eq(agents.sessionId, sessionId)))
    .orderBy(agents.startedAt)
    .all();
}

export function listEvents(
  db: Db,
  workspace: string,
  opts: { session?: string; limit?: number } = {},
) {
  const where = opts.session
    ? and(eq(events.workspaceId, workspace), eq(events.sessionId, opts.session))
    : eq(events.workspaceId, workspace);
  return db
    .select()
    .from(events)
    .where(where)
    .orderBy(desc(events.ts))
    .limit(opts.limit ?? 100)
    .all();
}

type EventRow = typeof events.$inferSelect;

/** Convierte una fila guardada de nuevo al formato de evento común. */
export function rowToEvent(row: EventRow): AgentEvent {
  const hasUsage = row.tokensIn !== null || row.tokensOut !== null || row.usd !== null;
  return {
    id: row.id,
    ts: row.ts,
    source: row.source as AgentEvent['source'],
    provider: row.provider,
    workspace: row.workspaceId,
    project: row.project,
    session: row.sessionId,
    agent: { id: row.agentId, parent: row.agentParent, type: row.agentType, role: row.agentRole },
    kind: row.kind as AgentEvent['kind'],
    summary: row.summary,
    status: row.status as AgentEvent['status'],
    usage: hasUsage
      ? {
          in: row.tokensIn ?? 0,
          out: row.tokensOut ?? 0,
          cacheRead: row.cacheRead ?? 0,
          cacheWrite: row.cacheWrite ?? 0,
          usd: row.usd ?? 0,
        }
      : null,
    durationMs: row.durationMs,
    model: row.model,
  };
}

/** Agentes de varias sesiones con su consumo acumulado. */
export function listAgentSummaries(
  db: Db,
  workspace: string,
  sessionIds: string[],
): AgentSummary[] {
  if (sessionIds.length === 0) return [];
  const rows = db
    .select()
    .from(agents)
    .where(and(eq(agents.workspaceId, workspace), inArray(agents.sessionId, sessionIds)))
    .orderBy(agents.startedAt)
    .all();
  const usage = db
    .select({
      sessionId: events.sessionId,
      agentId: sql<string>`coalesce(${events.agentId}, ${MAIN_AGENT})`.as('agent_key'),
      tokensIn: sql<number>`coalesce(sum(${events.tokensIn}), 0)`.as('sum_in'),
      tokensOut: sql<number>`coalesce(sum(${events.tokensOut}), 0)`.as('sum_out'),
      usd: sql<number>`coalesce(sum(${events.usd}), 0)`.as('sum_usd'),
    })
    .from(events)
    .where(
      and(
        eq(events.workspaceId, workspace),
        inArray(events.sessionId, sessionIds),
        eq(events.kind, 'usage'),
      ),
    )
    .groupBy(events.sessionId, sql`agent_key`)
    .all();
  const key = (sessionId: string, agentId: string) => `${sessionId}\u0000${agentId}`;
  const totals = new Map(usage.map((u) => [key(u.sessionId, u.agentId), u]));
  return rows.map((row) => {
    const total = totals.get(key(row.sessionId, row.id));
    return {
      sessionId: row.sessionId,
      id: row.id,
      parentId: row.parentId,
      type: row.type,
      role: row.role,
      status: row.status === 'ended' ? 'ended' : 'active',
      startedAt: row.startedAt,
      endedAt: row.endedAt,
      lastEventAt: row.lastEventAt,
      tokensIn: total?.tokensIn ?? 0,
      tokensOut: total?.tokensOut ?? 0,
      usd: total?.usd ?? 0,
    };
  });
}

/** Rol del agente principal de una sesión, decidido en su `SessionStart`. */
export function sessionRole(db: Db, workspace: string, sessionId: string): string | null {
  const row = db
    .select({ role: agents.role })
    .from(agents)
    .where(
      and(
        eq(agents.workspaceId, workspace),
        eq(agents.sessionId, sessionId),
        eq(agents.id, MAIN_AGENT),
      ),
    )
    .get();
  return row?.role ?? null;
}

/** Tareas a partir de los eventos `task.created` y `task.completed`, las más recientes. */
export function listTasks(db: Db, workspace: string, limit = 500): TaskSummary[] {
  const rows = db
    .select()
    .from(events)
    .where(
      and(
        eq(events.workspaceId, workspace),
        inArray(events.kind, ['task.created', 'task.completed']),
      ),
    )
    .orderBy(desc(events.ts))
    .limit(limit * 2)
    .all();
  return buildTasks(rows.map(rowToEvent)).slice(-limit);
}

export type EventSnapshot = Pick<Snapshot, 'sessions' | 'agents' | 'events'>;

export function buildSnapshot(
  db: Db,
  workspace: string,
  opts: { sessions?: number; events?: number } = {},
): EventSnapshot {
  const sessionList = listSessions(db, workspace, opts.sessions ?? 20);
  const ids = sessionList.map((s) => s.id);
  const recent =
    ids.length === 0
      ? []
      : db
          .select()
          .from(events)
          .where(and(eq(events.workspaceId, workspace), inArray(events.sessionId, ids)))
          .orderBy(desc(events.ts))
          .limit(opts.events ?? 300)
          .all();
  return {
    sessions: sessionList,
    agents: listAgentSummaries(db, workspace, ids),
    events: recent.map(rowToEvent),
  };
}

/** La sesión tiene eventos de los hooks u OpenTelemetry (no solo importados del historial). */
export function hasLiveEvents(db: Db, workspace: string, sessionId: string): boolean {
  const row = db
    .select({ id: events.id })
    .from(events)
    .where(
      and(
        eq(events.workspaceId, workspace),
        eq(events.sessionId, sessionId),
        ne(events.source, 'claude-code-import'),
      ),
    )
    .limit(1)
    .get();
  return row !== undefined;
}
