import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  isSessionId,
  permissionDecisionSchema,
  sendMessageSchema,
  startSessionSchema,
} from '@ai-office/shared';
import { ControlError, type ControlManager } from '../adapters/claude-code/control.js';
import {
  listProjects,
  openSessions,
  sessionProject,
  type HistoryOptions,
} from '../adapters/claude-code/history.js';
import { isAuthorized } from '../token.js';

/**
 * Rutas que ejecutan Claude Code en el ordenador. Además de las defensas de `app.ts`
 * (solo localhost, `Host` y `Origin` locales), todas exigen el token local.
 */

export interface ControlDeps {
  control: ControlManager;
  token: string;
  history: () => HistoryOptions;
}

function badRequest(reply: FastifyReply, error: z.ZodError) {
  const message = error.issues.map((i) => `${i.path.join('.') || 'cuerpo'}: ${i.message}`);
  return reply.code(400).send({ error: message.join('; ') });
}

export function registerControlRoutes(app: FastifyInstance, deps: ControlDeps): void {
  const { control } = deps;

  const requireToken = async (request: FastifyRequest, reply: FastifyReply) => {
    if (!isAuthorized(request.headers.authorization, deps.token)) {
      return reply.code(401).send({ error: 'Token no válido' });
    }
  };

  /** Traduce los errores del gestor a respuestas HTTP. */
  const run = async (reply: FastifyReply, fn: () => unknown) => {
    try {
      return await fn();
    } catch (error) {
      if (error instanceof ControlError) {
        return reply.code(error.status).send({ error: error.message });
      }
      throw error;
    }
  };

  /** Solo se lanzan sesiones en carpetas que el panel lista como proyectos. */
  const knownProject = (path: string) =>
    listProjects(deps.history()).find((p) => p.exists && p.path === path);

  // El panel lee el token de aquí. Otra web abierta en el navegador no puede leer esta
  // respuesta: no hay cabeceras CORS y `app.ts` rechaza orígenes que no sean locales.
  app.get('/api/control/token', async () => ({ token: deps.token }));

  app.get('/api/control', { onRequest: requireToken }, async () => control.state());

  app.post('/api/control/sessions', { onRequest: requireToken }, async (request, reply) => {
    const parsed = startSessionSchema.safeParse(request.body);
    if (!parsed.success) return badRequest(reply, parsed.error);
    if (!knownProject(parsed.data.project)) {
      return reply.code(400).send({ error: 'Ese proyecto no está en la lista de Proyectos' });
    }
    return run(reply, async () => {
      const session = await control.start(parsed.data);
      return reply.code(201).send({ session });
    });
  });

  app.post<{ Params: { id: string } }>(
    '/api/control/sessions/:id/messages',
    { onRequest: requireToken },
    async (request, reply) => {
      const { id } = request.params;
      const parsed = sendMessageSchema.safeParse(request.body);
      if (!parsed.success) return badRequest(reply, parsed.error);
      const { text, fork, permissionMode } = parsed.data;
      if (!isSessionId(id)) return reply.code(404).send({ error: 'No existe esa sesión' });

      if (control.isLive(id) && !fork) {
        return run(reply, () => {
          control.send(id, text);
          return { session: control.state().sessions.find((s) => s.id === id) };
        });
      }
      // Una sesión cerrada se reanuda; una abierta en otra ventana solo admite una copia.
      if (!fork && openSessions(deps.history().claudeDir).has(id)) {
        return reply.code(409).send({
          error: 'La sesión está abierta en otra ventana. Ciérrala allí o escribe en una copia.',
        });
      }
      const project = sessionProject(deps.history(), id);
      if (!project) return reply.code(404).send({ error: 'No existe esa sesión en el historial' });
      return run(reply, async () => {
        const session = await control.start({
          project,
          prompt: text,
          role: null,
          model: null,
          permissionMode,
          resume: id,
          fork,
        });
        return reply.code(201).send({ session });
      });
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/control/sessions/:id/interrupt',
    { onRequest: requireToken },
    async (request, reply) =>
      run(reply, async () => {
        await control.interrupt(request.params.id);
        return {};
      }),
  );

  app.post<{ Params: { id: string } }>(
    '/api/control/sessions/:id/stop',
    { onRequest: requireToken },
    async (request, reply) =>
      run(reply, () => {
        control.stop(request.params.id);
        return {};
      }),
  );

  app.post<{ Params: { id: string } }>(
    '/api/control/permissions/:id',
    { onRequest: requireToken },
    async (request, reply) => {
      const parsed = permissionDecisionSchema.safeParse(request.body);
      if (!parsed.success) return badRequest(reply, parsed.error);
      return run(reply, () => {
        control.decide(request.params.id, parsed.data.allow, parsed.data.message);
        return {};
      });
    },
  );
}
