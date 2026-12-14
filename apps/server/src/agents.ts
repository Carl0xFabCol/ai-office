import { and, asc, eq } from 'drizzle-orm';
import {
  DEFAULT_AGENTS,
  DEFAULT_ROLE_AGENTS,
  type Agent,
  type AgentEngine,
} from '@ai-office/shared';
import type { Db } from './db/client.js';
import { agentProfiles, roles } from './db/schema.js';

export function listAgents(db: Db, workspace: string): Agent[] {
  return db
    .select()
    .from(agentProfiles)
    .where(eq(agentProfiles.workspaceId, workspace))
    .orderBy(asc(agentProfiles.position), asc(agentProfiles.id))
    .all()
    .map((row) => ({
      id: row.id,
      name: row.name,
      engine: row.engine as AgentEngine,
      model: row.model,
    }));
}

/** Sustituye la biblioteca entera y deja sin agente los roles cuyo agente desaparece. */
export function saveAgents(db: Db, workspace: string, list: Agent[], now: Date): Agent[] {
  db.transaction((tx) => {
    tx.delete(agentProfiles).where(eq(agentProfiles.workspaceId, workspace)).run();
    list.forEach((agent, position) =>
      tx
        .insert(agentProfiles)
        .values({ workspaceId: workspace, ...agent, position, updatedAt: now.toISOString() })
        .run(),
    );
    const ids = new Set(list.map((a) => a.id));
    for (const role of tx.select().from(roles).where(eq(roles.workspaceId, workspace)).all())
      if (role.agentId && !ids.has(role.agentId))
        tx.update(roles)
          .set({ agentId: null })
          .where(and(eq(roles.workspaceId, workspace), eq(roles.id, role.id)))
          .run();
  });
  return listAgents(db, workspace);
}

export function assignAgent(
  db: Db,
  workspace: string,
  role: string,
  agent: string | null,
  now: Date,
): boolean {
  if (agent && !listAgents(db, workspace).some((a) => a.id === agent)) return false;
  return (
    db
      .update(roles)
      .set({ agentId: agent, updatedAt: now.toISOString() })
      .where(and(eq(roles.workspaceId, workspace), eq(roles.id, role)))
      .run().changes > 0
  );
}

/** Crea la biblioteca inicial y asigna los roles por defecto que aún no tengan agente. */
export function seedDefaultAgents(db: Db, workspace: string, now: Date): void {
  if (listAgents(db, workspace).length > 0) return;
  saveAgents(db, workspace, DEFAULT_AGENTS, now);
  for (const [role, agent] of Object.entries(DEFAULT_ROLE_AGENTS)) {
    const row = db
      .select()
      .from(roles)
      .where(and(eq(roles.workspaceId, workspace), eq(roles.id, role)))
      .get();
    if (row && !row.agentId) assignAgent(db, workspace, role, agent, now);
  }
}
