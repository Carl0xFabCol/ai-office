import { and, asc, eq, sql } from 'drizzle-orm';
import { DEFAULT_ROLES, type Role, type RoleInput } from '@ai-office/shared';
import type { Db } from './db/client.js';
import { roles } from './db/schema.js';

type RoleRow = typeof roles.$inferSelect;

function rowToRole(row: RoleRow): Role {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    tools: row.tools === null ? null : (JSON.parse(row.tools) as string[]),
    model: row.model,
    instructions: row.instructions,
    agent: row.agentId,
    position: row.position,
    updatedAt: row.updatedAt,
  };
}

export function listRoles(db: Db, workspace: string): Role[] {
  return db
    .select()
    .from(roles)
    .where(eq(roles.workspaceId, workspace))
    .orderBy(asc(roles.position), asc(roles.id))
    .all()
    .map(rowToRole);
}

export function getRole(db: Db, workspace: string, id: string): Role | undefined {
  const row = db
    .select()
    .from(roles)
    .where(and(eq(roles.workspaceId, workspace), eq(roles.id, id)))
    .get();
  return row ? rowToRole(row) : undefined;
}

const values = (input: RoleInput) => ({
  name: input.name,
  description: input.description,
  tools: input.tools === null ? null : JSON.stringify(input.tools),
  model: input.model,
  instructions: input.instructions,
});

export class RoleExistsError extends Error {}

export function createRole(db: Db, workspace: string, input: RoleInput, now: Date): Role {
  if (getRole(db, workspace, input.id)) throw new RoleExistsError(`Ya existe el rol ${input.id}`);
  const max = db
    .select({ max: sql<number | null>`max(${roles.position})` })
    .from(roles)
    .where(eq(roles.workspaceId, workspace))
    .get();
  db.insert(roles)
    .values({
      workspaceId: workspace,
      id: input.id,
      ...values(input),
      position: (max?.max ?? -1) + 1,
      updatedAt: now.toISOString(),
    })
    .run();
  return getRole(db, workspace, input.id)!;
}

/** Actualiza un rol; el id no cambia porque es el nombre del archivo de agente. */
export function updateRole(
  db: Db,
  workspace: string,
  id: string,
  input: RoleInput,
  now: Date,
): Role | undefined {
  const result = db
    .update(roles)
    .set({ ...values(input), updatedAt: now.toISOString() })
    .where(and(eq(roles.workspaceId, workspace), eq(roles.id, id)))
    .run();
  return result.changes > 0 ? getRole(db, workspace, id) : undefined;
}

export function deleteRole(db: Db, workspace: string, id: string): boolean {
  const result = db
    .delete(roles)
    .where(and(eq(roles.workspaceId, workspace), eq(roles.id, id)))
    .run();
  return result.changes > 0;
}

/** Crea los roles por defecto si el espacio de trabajo no tiene ninguno. */
export function seedDefaultRoles(db: Db, workspace: string, now: Date): void {
  if (listRoles(db, workspace).length > 0) return;
  for (const input of DEFAULT_ROLES) createRole(db, workspace, input, now);
}
