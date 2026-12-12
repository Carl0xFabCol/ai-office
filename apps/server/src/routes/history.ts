import { statSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { and, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Preferences } from '@ai-office/shared';
import {
  listProjects,
  listProjectSessions,
  readConversation,
  SessionNotFoundError,
  type HistoryOptions,
} from '../adapters/claude-code/history.js';
import type { Db } from '../db/client.js';
import { preferences } from '../db/schema.js';

/**
 * Proyectos, sesiones pasadas y conversaciones del historial de Claude Code (solo lectura),
 * y las preferencias que los afectan. El texto de las conversaciones no se guarda.
 */

export interface HistoryDeps {
  db: Db;
  workspace: string;
  now: () => Date;
  claudeDir: string;
  defaultProjectsRoot: string;
}

const PROJECTS_ROOT = 'projectsRoot';

export function getPreferences(
  deps: Pick<HistoryDeps, 'db' | 'workspace' | 'defaultProjectsRoot'>,
): Preferences {
  const row = deps.db
    .select()
    .from(preferences)
    .where(and(eq(preferences.workspaceId, deps.workspace), eq(preferences.key, PROJECTS_ROOT)))
    .get();
  return { projectsRoot: row?.value ?? deps.defaultProjectsRoot };
}

const isDirectory = (path: string) => {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
};

const preferencesSchema = z.object({
  projectsRoot: z
    .string()
    .trim()
    .min(1)
    .max(1000)
    .refine(isAbsolute, 'tiene que ser una ruta completa')
    .refine(isDirectory, 'la carpeta no existe'),
});

const pageSchema = z.object({
  offset: z.coerce.number().int().min(0).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(150),
});

/** Dónde leer el historial, con la carpeta raíz elegida en Ajustes. */
export function historyOptions(deps: HistoryDeps): HistoryOptions {
  const root = getPreferences(deps).projectsRoot;
  return { claudeDir: deps.claudeDir, projectsRoot: isDirectory(root) ? root : null };
}

export function registerHistoryRoutes(app: FastifyInstance, deps: HistoryDeps): void {
  const options = () => historyOptions(deps);

  app.get('/api/preferences', async () => getPreferences(deps));

  app.put('/api/preferences', async (request, reply) => {
    const parsed = preferencesSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
      });
    }
    const value = parsed.data.projectsRoot;
    const updatedAt = deps.now().toISOString();
    deps.db
      .insert(preferences)
      .values({ workspaceId: deps.workspace, key: PROJECTS_ROOT, value, updatedAt })
      .onConflictDoUpdate({
        target: [preferences.workspaceId, preferences.key],
        set: { value, updatedAt },
      })
      .run();
    return getPreferences(deps);
  });

  app.get('/api/projects', async () => ({ projects: listProjects(options()) }));

  app.get<{ Querystring: { path?: string } }>('/api/projects/sessions', async (request, reply) => {
    const path = request.query.path;
    if (!path || !isAbsolute(path)) {
      return reply.code(400).send({ error: 'path tiene que ser la ruta completa del proyecto' });
    }
    return { sessions: listProjectSessions(options(), path) };
  });

  app.get<{ Params: { id: string }; Querystring: Record<string, string> }>(
    '/api/sessions/:id/messages',
    async (request, reply) => {
      const page = pageSchema.safeParse(request.query);
      if (!page.success) return reply.code(400).send({ error: 'offset o limit no válidos' });
      try {
        return readConversation(options(), request.params.id, {
          limit: page.data.limit,
          ...(page.data.offset === undefined ? {} : { offset: page.data.offset }),
        });
      } catch (error) {
        if (error instanceof SessionNotFoundError) {
          return reply.code(404).send({ error: error.message });
        }
        throw error;
      }
    },
  );
}
