import Fastify, { type FastifyInstance } from 'fastify';
import { generateSampleEvents } from '@ai-office/shared';

export interface BuildOptions {
  logger?: boolean;
}

export function buildApp(options: BuildOptions = {}): FastifyInstance {
  const app = Fastify({ logger: options.logger ?? false });

  app.get('/health', async () => ({ status: 'ok', version: '0.0.0' }));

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
