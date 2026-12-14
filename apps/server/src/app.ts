import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { EventEmitter } from 'node:events';
import serverPackage from '../package.json' with { type: 'json' };
import { query as sdkQuery } from '@anthropic-ai/claude-agent-sdk';
import websocket from '@fastify/websocket';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import {
  generateSampleEvents,
  type AgentEvent,
  type LiveMessage,
  type Snapshot,
} from '@ai-office/shared';
import {
  hookToEvent,
  InvalidHookError,
  sessionStartResponse,
  type RoleQuery,
} from './adapters/claude-code/hooks.js';
import { ControlManager, type QueryFn } from './adapters/claude-code/control.js';
import { otlpLogsToEvents } from './adapters/claude-code/otlp.js';
import type { Db } from './db/client.js';
import { advancePipeline, listPhaseViews, projectsWithPhases } from './pipeline.js';
import { getRole, listRoles, seedDefaultRoles } from './roles.js';
import { seedDefaultAgents } from './agents.js';
import { registerControlRoutes } from './routes/control.js';
import {
  getPreferences,
  historyOptions,
  registerHistoryRoutes,
  type HistoryDeps,
} from './routes/history.js';
import { registerFactory } from './routes/factory.js';
import { memoryStore, type SecretStore } from './secrets.js';
import { executorTelemetry } from './adapters/telemetry.js';
import { registerOfficeRoutes } from './routes/office.js';
import { sessionContext } from './session-context.js';
import {
  buildSnapshot,
  listAgents,
  listEvents,
  listSessions,
  listTasks,
  projectForSession,
  sessionRole,
  storeEvents,
} from './store.js';
import { isAuthorized } from './token.js';
import { budgetStatus } from './budget.js';
import { registerSettingsRoutes } from './routes/settings.js';
import { registerStatic } from './static.js';

export interface BuildOptions {
  db: Db;
  token: string;
  workspace?: string;
  logger?: boolean;
  now?: () => Date;
  /** Carpeta de configuración de Claude Code (historial de sesiones). */
  claudeDir?: string;
  /** Carpeta raíz de proyectos mientras no se elija otra en Ajustes. */
  projectsRoot?: string;
  /** Arranque de Claude Code con el Agent SDK; los tests lo sustituyen. */
  query?: QueryFn;
  /** Datos que muestra Ajustes. */
  port?: number;
  home?: string;
  dbPath?: string;
  /** Interfaz compilada que se sirve en `/`; null para no servirla. */
  webDir?: string | null;
  /** Ejecutable de Claude Code para lanzar sesiones (por defecto, el del SDK). */
  claudePath?: string | undefined;
  /** Dónde se guardan las claves de API; por defecto, solo en memoria. */
  secrets?: SecretStore;
}

const LOCAL_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/;
/**
 * Orígenes locales: el navegador en localhost y la ventana de la app de escritorio
 * (Tauri usa `http://tauri.localhost` en Windows y `tauri://localhost` en macOS y Linux).
 */
export const LOCAL_ORIGIN =
  /^(https?:\/\/(127\.0\.0\.1|localhost|\[::1\]|tauri\.localhost)(:\d+)?|tauri:\/\/localhost)$/;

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
    // Un WebSocket no está sujeto a CORS: cualquier web abierta en el navegador podría
    // conectarse a /api/live. Si el navegador declara un origen, tiene que ser local.
    const origin = request.headers.origin;
    if (origin !== undefined && !LOCAL_ORIGIN.test(origin)) {
      return reply.code(403).send({ error: 'Origen no permitido' });
    }
  });

  seedDefaultRoles(db, workspace, now());
  seedDefaultAgents(db, workspace, now());

  // Cada cambio se reenvía a las interfaces conectadas.
  const bus = new EventEmitter();
  bus.setMaxListeners(100);
  const broadcast = (message: LiveMessage) => bus.emit('message', message);
  const broadcastRoles = () => broadcast({ type: 'roles', roles: listRoles(db, workspace) });
  const broadcastPhases = () =>
    broadcast({ type: 'phases', phases: listPhaseViews(db, workspace) });

  const PIPELINE_KINDS = new Set<AgentEvent['kind']>([
    'task.created',
    'task.completed',
    'tool.finished',
  ]);

  /** Evalúa el pipeline de los proyectos afectados y avisa si una fase espera aprobación. */
  const runPipeline = (batch: AgentEvent[]) => {
    const withPhases = projectsWithPhases(db, workspace);
    const touched = new Map<string, AgentEvent>();
    for (const e of batch) {
      if (PIPELINE_KINDS.has(e.kind) && withPhases.has(e.project)) touched.set(e.project, e);
    }
    if (touched.size === 0) return;
    const notices: AgentEvent[] = [];
    for (const [project, trigger] of touched) {
      const result = advancePipeline(db, workspace, project, now());
      for (const phase of result.awaitingApproval) {
        notices.push({
          id: `evt_${randomUUID()}`,
          ts: now().toISOString(),
          source: 'pipeline',
          provider: 'ai-office',
          workspace,
          project,
          session: trigger.session,
          agent: { id: null, parent: null, type: null, role: null },
          kind: 'approval.requested',
          summary: `Fase ${phase.name} lista: falta tu aprobación`,
          status: 'pending',
          usage: null,
          durationMs: null,
          model: null,
        });
      }
    }
    if (notices.length > 0) {
      storeEvents(db, notices);
      broadcast({ type: 'events', events: notices });
    }
    broadcastPhases();
  };

  const broadcastBudget = () =>
    broadcast({ type: 'budget', budget: budgetStatus(db, workspace, now()) });

  const ingest = (batch: AgentEvent[]) => {
    if (batch.length === 0) return;
    storeEvents(db, batch);
    broadcast({ type: 'events', events: batch });
    runPipeline(batch);
    if (batch.some((e) => e.usage !== null)) broadcastBudget();
  };

  const control = new ControlManager({
    query: options.query ?? (sdkQuery as QueryFn),
    now,
    onChange: (state) => broadcast({ type: 'control', control: state }),
    onConversation: (session) => broadcast({ type: 'conversation', session }),
    ...(options.claudePath ? { claudePath: options.claudePath } : {}),
  });
  app.addHook('onClose', async () => control.closeAll());

  const snapshot = (): Snapshot => ({
    ...buildSnapshot(db, workspace),
    control: control.state(),
    roles: listRoles(db, workspace),
    phases: listPhaseViews(db, workspace),
    tasks: listTasks(db, workspace),
    budget: budgetStatus(db, workspace, now()),
  });

  /**
   * Rol de quien envía un hook: el agente con nombre si es un rol (`--agent` o subagente);
   * si no, el de la sesión. Una sesión sin `--agent` en un proyecto con pipeline coordina.
   */
  const roleFor = (q: RoleQuery): string | null => {
    if (q.agentType && getRole(db, workspace, q.agentType)) return q.agentType;
    if (q.starting && q.agentId === null) {
      return projectsWithPhases(db, workspace).has(q.project) &&
        getRole(db, workspace, 'coordinador')
        ? 'coordinador'
        : null;
    }
    return sessionRole(db, workspace, q.session);
  };

  app.register(websocket);
  app.register(async (scoped) => {
    scoped.get('/api/live', { websocket: true }, (socket) => {
      const send = (message: LiveMessage) => socket.send(JSON.stringify(message));
      send({ type: 'snapshot', snapshot: snapshot() });
      bus.on('message', send);
      socket.on('close', () => bus.off('message', send));
    });
  });

  const requireToken = async (request: FastifyRequest, reply: FastifyReply) => {
    if (!isAuthorized(request.headers.authorization, token)) {
      return reply.code(401).send({ error: 'Token no válido' });
    }
  };

  app.get('/health', async () => ({ status: 'ok', version: serverPackage.version }));

  // Receptor de hooks de Claude Code. Responde enseguida y sin decisiones: nunca
  // bloquea ni modifica lo que hace Claude Code. En SessionStart añade el rol y la fase.
  app.post('/hooks', { onRequest: requireToken }, async (request, reply) => {
    try {
      const event = hookToEvent(request.body, { workspace, now, roleFor });
      if (event) ingest([event]);
      if (event?.kind === 'session.started') {
        const role = event.agent.role ? getRole(db, workspace, event.agent.role) : undefined;
        const phase = listPhaseViews(db, workspace, event.project).find(
          (p) => p.status === 'active',
        );
        return sessionStartResponse(sessionContext(role, phase));
      }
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
    ingest(events);
    return {};
  });
  // Métricas y trazas se aceptan para que el exportador no registre errores,
  // pero el MVP obtiene tokens y coste de los eventos `api_request`.
  app.post('/v1/metrics', { onRequest: requireToken }, async () => ({}));
  app.post('/v1/traces', { onRequest: requireToken }, async () => ({}));

  app.get('/api/snapshot', async () => snapshot());

  app.get('/api/tasks', async () => ({ tasks: listTasks(db, workspace) }));

  registerOfficeRoutes(app, {
    db,
    workspace,
    now,
    onRolesChanged: broadcastRoles,
    onPhasesChanged: (project) => {
      advancePipeline(db, workspace, project, now());
      broadcastPhases();
    },
  });

  const historyDeps: HistoryDeps = {
    db,
    workspace,
    now,
    claudeDir: options.claudeDir ?? join(homedir(), '.claude'),
    defaultProjectsRoot: options.projectsRoot ?? join(homedir(), 'Documents'),
  };
  registerHistoryRoutes(app, historyDeps);
  const telemetry = executorTelemetry(workspace, now, ingest, () =>
    app.log.warn('No se pudo registrar la telemetría del proveedor.'),
  );
  app.addHook('onClose', async () => telemetry.close());
  registerFactory(
    app,
    db,
    workspace,
    options.home ?? join(homedir(), '.ai-office'),
    requireToken,
    () => getPreferences(historyDeps).projectsRoot,
    telemetry.start,
    options.secrets ?? memoryStore(),
  );
  registerControlRoutes(app, { control, token, history: () => historyOptions(historyDeps) });
  registerSettingsRoutes(app, {
    db,
    workspace,
    now,
    token,
    port: options.port ?? 4100,
    home: options.home ?? join(homedir(), '.ai-office'),
    dbPath: options.dbPath ?? join(homedir(), '.ai-office', 'ai-office.sqlite'),
    claudeDir: historyDeps.claudeDir,
    onBudgetChanged: broadcastBudget,
    // Las sesiones importadas pueden ser muchas: se reenvía el estado completo.
    onImported: (result) => {
      if (result.events > 0) broadcast({ type: 'snapshot', snapshot: snapshot() });
    },
  });
  registerStatic(app, options.webDir ?? null);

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
