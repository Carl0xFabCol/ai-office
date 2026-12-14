import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { agentListSchema, phaseInputSchema, roleInputSchema } from '@ai-office/shared';
import { assignAgent, listAgents, saveAgents } from '../agents.js';
import {
  InvalidProjectError,
  readRoleFile,
  removeRoleFile,
  roleFileStatus,
  writeRoleFiles,
} from '../adapters/claude-code/agent-files.js';
import type { Db } from '../db/client.js';
import {
  activatePhase,
  approvePhase,
  createDefaultPipeline,
  createPhase,
  deletePhase,
  getPhase,
  listPhaseViews,
  updatePhase,
} from '../pipeline.js';
import {
  createRole,
  deleteRole,
  getRole,
  listRoles,
  RoleExistsError,
  updateRole,
} from '../roles.js';

/**
 * API de roles y pipeline. Solo escucha en localhost y rechaza orígenes ajenos (ver app.ts),
 * así que una web abierta en el navegador no puede escribir archivos en tus proyectos.
 */

export interface OfficeDeps {
  db: Db;
  workspace: string;
  now: () => Date;
  onRolesChanged: () => void;
  onPhasesChanged: (project: string) => void;
}

const projectSchema = z.object({ project: z.string().min(1).max(1000) });

function badRequest(reply: FastifyReply, error: z.ZodError | Error) {
  const message =
    error instanceof z.ZodError
      ? error.issues.map((i) => `${i.path.join('.') || 'cuerpo'}: ${i.message}`).join('; ')
      : error.message;
  return reply.code(400).send({ error: message });
}

const notFound = (reply: FastifyReply, what: string) =>
  reply.code(404).send({ error: `No existe ${what}` });

export function registerOfficeRoutes(app: FastifyInstance, deps: OfficeDeps): void {
  const { db, workspace, now } = deps;

  /** Ejecuta una operación sobre archivos de un proyecto y traduce sus errores. */
  const withProject = <T>(reply: FastifyReply, fn: () => T): T | FastifyReply => {
    try {
      return fn();
    } catch (error) {
      if (error instanceof InvalidProjectError) return badRequest(reply, error);
      throw error;
    }
  };

  // Agentes ----------------------------------------------------------------------------

  app.get('/api/agents', async () => ({ agents: listAgents(db, workspace) }));

  app.put('/api/agents', async (request, reply) => {
    const parsed = z.object({ agents: agentListSchema }).safeParse(request.body);
    if (!parsed.success) return badRequest(reply, parsed.error);
    const agents = saveAgents(db, workspace, parsed.data.agents, now());
    deps.onRolesChanged();
    return { agents };
  });

  app.put<{ Params: { id: string } }>('/api/roles/:id/agent', async (request, reply) => {
    const parsed = z.object({ agent: z.string().nullable() }).safeParse(request.body);
    if (!parsed.success) return badRequest(reply, parsed.error);
    if (!assignAgent(db, workspace, request.params.id, parsed.data.agent, now()))
      return notFound(reply, 'ese rol o ese agente');
    deps.onRolesChanged();
    return { role: getRole(db, workspace, request.params.id) };
  });

  // Roles ----------------------------------------------------------------------------

  app.get('/api/roles', async () => ({ roles: listRoles(db, workspace) }));

  app.post('/api/roles', async (request, reply) => {
    const parsed = roleInputSchema.safeParse(request.body);
    if (!parsed.success) return badRequest(reply, parsed.error);
    try {
      const role = createRole(db, workspace, parsed.data, now());
      deps.onRolesChanged();
      return reply.code(201).send({ role });
    } catch (error) {
      if (error instanceof RoleExistsError) return reply.code(409).send({ error: error.message });
      throw error;
    }
  });

  app.put<{ Params: { id: string } }>('/api/roles/:id', async (request, reply) => {
    const body = request.body as Record<string, unknown> | null;
    const parsed = roleInputSchema.safeParse({ ...(body ?? {}), id: request.params.id });
    if (!parsed.success) return badRequest(reply, parsed.error);
    const role = updateRole(db, workspace, request.params.id, parsed.data, now());
    if (!role) return notFound(reply, 'ese rol');
    deps.onRolesChanged();
    return { role };
  });

  app.delete<{ Params: { id: string }; Querystring: { project?: string } }>(
    '/api/roles/:id',
    async (request, reply) => {
      const { id } = request.params;
      if (!getRole(db, workspace, id)) return notFound(reply, 'ese rol');
      let fileRemoved = false;
      if (request.query.project) {
        const project = request.query.project;
        const result = withProject(reply, () => removeRoleFile(project, id));
        if (typeof result !== 'boolean') return result;
        fileRemoved = result;
      }
      deleteRole(db, workspace, id);
      deps.onRolesChanged();
      return { deleted: id, fileRemoved };
    },
  );

  // Archivos de agente del proyecto observado (.claude/agents/<id>.md).
  app.get<{ Querystring: { project?: string } }>('/api/roles/files', async (request, reply) => {
    const parsed = projectSchema.safeParse(request.query);
    if (!parsed.success) return badRequest(reply, parsed.error);
    return withProject(reply, () => ({
      files: roleFileStatus(parsed.data.project, listRoles(db, workspace)),
    }));
  });

  app.post('/api/roles/files', async (request, reply) => {
    const parsed = projectSchema.safeParse(request.body);
    if (!parsed.success) return badRequest(reply, parsed.error);
    return withProject(reply, () => ({
      written: writeRoleFiles(parsed.data.project, listRoles(db, workspace)),
    }));
  });

  /** Sustituye el rol guardado por lo que diga su archivo en el proyecto. */
  app.post<{ Params: { id: string } }>('/api/roles/:id/import', async (request, reply) => {
    const parsed = projectSchema.safeParse(request.body);
    if (!parsed.success) return badRequest(reply, parsed.error);
    const { id } = request.params;
    if (!getRole(db, workspace, id)) return notFound(reply, 'ese rol');
    let input;
    try {
      input = readRoleFile(parsed.data.project, id);
    } catch (error) {
      if (error instanceof InvalidProjectError) return badRequest(reply, error);
      throw error;
    }
    if (input === null) return notFound(reply, 'un archivo de agente válido para ese rol');
    const valid = roleInputSchema.safeParse({ ...input, id });
    if (!valid.success) return badRequest(reply, valid.error);
    const role = updateRole(db, workspace, id, valid.data, now());
    deps.onRolesChanged();
    return { role };
  });

  // Pipeline -------------------------------------------------------------------------

  app.get<{ Querystring: { project?: string } }>('/api/phases', async (request) => ({
    phases: listPhaseViews(db, workspace, request.query.project || undefined),
  }));

  app.post('/api/phases', async (request, reply) => {
    const parsed = phaseInputSchema.and(projectSchema).safeParse(request.body);
    if (!parsed.success) return badRequest(reply, parsed.error);
    const { project, ...input } = parsed.data;
    const phase = createPhase(db, workspace, project, input, now());
    deps.onPhasesChanged(project);
    return reply.code(201).send({ phase });
  });

  /** Crea el pipeline por defecto si el proyecto aún no tiene fases. */
  app.post('/api/phases/default', async (request, reply) => {
    const parsed = projectSchema.safeParse(request.body);
    if (!parsed.success) return badRequest(reply, parsed.error);
    const phases = createDefaultPipeline(db, workspace, parsed.data.project, now());
    deps.onPhasesChanged(parsed.data.project);
    return { phases };
  });

  app.put<{ Params: { id: string } }>('/api/phases/:id', async (request, reply) => {
    const parsed = phaseInputSchema.safeParse(request.body);
    if (!parsed.success) return badRequest(reply, parsed.error);
    const phase = updatePhase(db, workspace, request.params.id, parsed.data);
    if (!phase) return notFound(reply, 'esa fase');
    deps.onPhasesChanged(phase.project);
    return { phase };
  });

  app.delete<{ Params: { id: string } }>('/api/phases/:id', async (request, reply) => {
    const phase = deletePhase(db, workspace, request.params.id, now());
    if (!phase) return notFound(reply, 'esa fase');
    deps.onPhasesChanged(phase.project);
    return { deleted: phase.id };
  });

  app.post<{ Params: { id: string } }>('/api/phases/:id/approve', async (request, reply) => {
    const phase = approvePhase(db, workspace, request.params.id, now());
    if (!phase) return notFound(reply, 'esa fase');
    deps.onPhasesChanged(phase.project);
    return { phase: getPhase(db, workspace, phase.id) };
  });

  app.post<{ Params: { id: string } }>('/api/phases/:id/activate', async (request, reply) => {
    const phase = activatePhase(db, workspace, request.params.id, now());
    if (!phase) return notFound(reply, 'esa fase');
    deps.onPhasesChanged(phase.project);
    return { phase: getPhase(db, workspace, phase.id) };
  });
}
