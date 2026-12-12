import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { generateSampleEvents } from '@ai-office/shared';
import { hookToEvent, InvalidHookError } from './adapters/claude-code/hooks.js';
import { otlpLogsToEvents } from './adapters/claude-code/otlp.js';
import type { Db } from './db/client.js';
import { listAgents, listEvents, listSessions, projectForSession, storeEvents } from './store.js';
import { isAuthorized } from './token.js';

export interface BuildOptions {
  db: Db;
  token: string;
  workspace?: string;
  logger?: boolean;
  now?: () => Date;
}

const LOCAL_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/;

export function buildApp(options: BuildOptions): FastifyInstance {
  const { db, token } = options;
  const workspace = options.workspace ?? 'local';
  const now = options.now ?? (() => new Date());
  // Los hooks pueden traer salidas de herramientas grandes; se descartan, pero hay que leerlas.
  const app = Fastify({ logger: options.logger ?? false, bodyLimit: 10 * 1024 * 1024 });

  // Defensa frente a DNS rebinding: solo se aceptan peticiones dirigidas a localhost.
  app.addHook('onRequest', async (request, reply) => {
    if (!LOCAL_HOST.test(request.headers.host ?? '')) {
      return reply.code(403).send({ error: 'Solo se aceptan peticiones locales' });
    }
  });

  const requireToken = async (request: FastifyRequest, reply: FastifyReply) => {
    if (!isAuthorized(request.headers.authorization, token)) {
      return reply.code(401).send({ error: 'Token no válido' });
    }
  };

  app.get('/health', async () => ({ status: 'ok', version: '0.1.0' }));

  // Receptor de hooks de Claude Code. Responde enseguida y sin decisiones:
  // nunca bloquea ni modifica lo que hace Claude Code.
  app.post('/hooks', { onRequest: requireToken }, async (request, reply) => {
    try {
      const event = hookToEvent(request.body, { workspace, now });
      if (event) storeEvents(db, [event]);
      return {};
    } catch (error) {
      if (error instanceof InvalidHookError) {
        return reply.code(400).send({ error: error.message });
      }
      request.log.error(error, 'No se pudo guardar el hook');
      return reply.code(500).send({ error: 'No se pudo guardar el evento' });
    }
  });

  // Receptor OTLP/HTTP en JSON (OTEL_EXPORTER_OTLP_PROTOCOL=http/json).
  app.post('/v1/logs', { onRequest: requireToken }, async (request) => {
    const events = otlpLogsToEvents(request.body, {
      workspace,
      now,
      projectForSession: (id) => projectForSession(db, workspace, id),
    });
    if (events.length > 0) storeEvents(db, events);
    return {};
  });
  // Métricas y trazas se aceptan para que el exportador no registre errores,
  // pero el MVP obtiene tokens y coste de los eventos `api_request`.
  app.post('/v1/metrics', { onRequest: requireToken }, async () => ({}));
  app.post('/v1/traces', { onRequest: requireToken }, async () => ({}));

  app.get<{ Querystring: { limit?: string } }>('/api/sessions', async (request) => ({
    sessions: listSessions(db, workspace, clampLimit(request.query.limit, 50)),
  }));

  app.get<{ Params: { id: string } }>('/api/sessions/:id/agents', async (request) => ({
    agents: listAgents(db, workspace, request.params.id),
  }));

  app.get<{ Querystring: { session?: string; limit?: string } }>(
    '/api/events',
    async (request) => ({
      events: listEvents(db, workspace, {
        ...(request.query.session ? { session: request.query.session } : {}),
        limit: clampLimit(request.query.limit, 100),
      }),
    }),
  );

  // Eventos de ejemplo para desarrollar la interfaz sin Claude Code.
  app.get<{ Querystring: { count?: string } }>('/api/events/sample', async (request, reply) => {
    const count = request.query.count === undefined ? 20 : Number(request.query.count);
    if (!Number.isInteger(count) || count < 1 || count > 500) {
      return reply.code(400).send({ error: 'count debe ser un entero entre 1 y 500' });
    }
    return { events: generateSampleEvents({ count }) };
  });

  return app;
}

function clampLimit(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? Math.min(n, 500) : fallback;
}
