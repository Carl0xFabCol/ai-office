import { index, integer, primaryKey, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const factoryRuns = sqliteTable(
  'factory_runs',
  {
    workspaceId: text('workspace_id').notNull(),
    id: text('id').notNull(),
    state: text('state').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.id] })],
);

/**
 * Todas las tablas llevan `workspace_id`, aunque de momento solo exista `local`.
 * Solo se guardan resúmenes y números: nunca el texto de prompts ni resultados.
 */

export const events = sqliteTable(
  'events',
  {
    workspaceId: text('workspace_id').notNull(),
    id: text('id').notNull(),
    ts: text('ts').notNull(),
    source: text('source').notNull(),
    provider: text('provider').notNull(),
    project: text('project').notNull(),
    sessionId: text('session_id').notNull(),
    agentId: text('agent_id'),
    agentParent: text('agent_parent'),
    agentType: text('agent_type'),
    agentRole: text('agent_role'),
    kind: text('kind').notNull(),
    summary: text('summary').notNull(),
    status: text('status').notNull(),
    tokensIn: integer('tokens_in'),
    tokensOut: integer('tokens_out'),
    cacheRead: integer('cache_read'),
    cacheWrite: integer('cache_write'),
    usd: real('usd'),
    durationMs: integer('duration_ms'),
    model: text('model'),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.id] }),
    index('events_session_ts').on(t.workspaceId, t.sessionId, t.ts),
    index('events_project_ts').on(t.workspaceId, t.project, t.ts),
  ],
);

export const sessions = sqliteTable(
  'sessions',
  {
    workspaceId: text('workspace_id').notNull(),
    id: text('id').notNull(),
    project: text('project').notNull(),
    provider: text('provider').notNull(),
    model: text('model'),
    startedAt: text('started_at').notNull(),
    endedAt: text('ended_at'),
    lastEventAt: text('last_event_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.id] })],
);

/** Agentes de una sesión. El agente principal usa el id `main`. */
export const agents = sqliteTable(
  'agents',
  {
    workspaceId: text('workspace_id').notNull(),
    sessionId: text('session_id').notNull(),
    id: text('id').notNull(),
    parentId: text('parent_id'),
    type: text('type'),
    role: text('role'),
    status: text('status').notNull(),
    startedAt: text('started_at').notNull(),
    endedAt: text('ended_at'),
    lastEventAt: text('last_event_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.sessionId, t.id] })],
);

/** Roles: agentes con nombre que se escriben en `.claude/agents/<id>.md` del proyecto. */
export const roles = sqliteTable(
  'roles',
  {
    workspaceId: text('workspace_id').notNull(),
    id: text('id').notNull(),
    name: text('name').notNull(),
    description: text('description').notNull(),
    /** Lista JSON de herramientas, o null para heredarlas todas. */
    tools: text('tools'),
    model: text('model'),
    instructions: text('instructions').notNull(),
    /** Agente de la biblioteca que hace el trabajo de este rol. */
    agentId: text('agent_id'),
    position: integer('position').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.id] })],
);

/** Biblioteca de agentes: proveedor y modelo. Las claves viven en el llavero, no aquí. */
export const agentProfiles = sqliteTable(
  'agent_profiles',
  {
    workspaceId: text('workspace_id').notNull(),
    id: text('id').notNull(),
    name: text('name').notNull(),
    engine: text('engine').notNull(),
    model: text('model').notNull(),
    position: integer('position').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.id] })],
);

/** Fases del pipeline de cada proyecto. */
export const phases = sqliteTable(
  'phases',
  {
    workspaceId: text('workspace_id').notNull(),
    id: text('id').notNull(),
    project: text('project').notNull(),
    sortOrder: integer('sort_order').notNull(),
    name: text('name').notNull(),
    goal: text('goal').notNull(),
    /** Lista JSON de condiciones de salida. */
    conditions: text('conditions').notNull(),
    status: text('status').notNull(),
    startedAt: text('started_at'),
    completedAt: text('completed_at'),
    approvedAt: text('approved_at'),
    approvalRequestedAt: text('approval_requested_at'),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.id] }),
    index('phases_project_order').on(t.workspaceId, t.project, t.sortOrder),
  ],
);

/** Preferencias del espacio de trabajo, como la carpeta raíz de proyectos. */
export const preferences = sqliteTable(
  'preferences',
  {
    workspaceId: text('workspace_id').notNull(),
    key: text('key').notNull(),
    value: text('value').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.key] })],
);
