import { and, desc, eq, sql } from 'drizzle-orm';
import { agentEventSchema, type AgentEvent } from '@ai-office/shared';
import type { Db } from './db/client.js';
import { agents, events, sessions } from './db/schema.js';

const MAIN_AGENT = 'main';

/**
 * Guarda eventos ya normalizados y mantiene al día las tablas de sesiones y agentes.
 * Valida cada evento con el esquema común antes de escribir.
 */
export function storeEvents(db: Db, input: AgentEvent[]): number {
  const valid = input.map((event) => agentEventSchema.parse(event));
  db.transaction((tx) => {
    for (const e of valid) {
      tx.insert(events)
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
            ...(e.kind === 'session.started' && e.model ? { model: e.model } : {}),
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
  return valid.length;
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

export function listSessions(db: Db, workspace: string, limit = 50) {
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
