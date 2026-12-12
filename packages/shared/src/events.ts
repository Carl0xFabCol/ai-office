import { z } from 'zod';

/**
 * Formato de evento común. Cada adaptador (hooks de Claude Code, OpenTelemetry,
 * agentes ejecutados por la app) traduce lo que recibe a este formato. El núcleo,
 * la base de datos y la interfaz solo conocen este tipo.
 *
 * Privacidad: `summary` es un resumen generado por reglas fijas. El texto completo
 * de prompts y resultados nunca forma parte de un evento.
 */

export const EVENT_KINDS = [
  'session.started',
  'session.ended',
  'turn.started',
  'turn.ended',
  'agent.started',
  'agent.ended',
  'tool.started',
  'tool.finished',
  'task.created',
  'task.completed',
  'usage',
  'approval.requested',
  'error',
] as const;

export const EVENT_SOURCES = [
  'claude-code-hook',
  'claude-code-otel',
  /** Sesiones pasadas importadas de los transcripts de Claude Code. */
  'claude-code-import',
  'executor',
  /** Avisos generados por el pipeline de AI Office (p. ej. fase lista para aprobar). */
  'pipeline',
  'sample',
] as const;

export const EVENT_STATUSES = ['ok', 'error', 'pending'] as const;

export const eventKindSchema = z.enum(EVENT_KINDS);
export const eventSourceSchema = z.enum(EVENT_SOURCES);
export const eventStatusSchema = z.enum(EVENT_STATUSES);

export const agentRefSchema = z.object({
  /** Identificador del subagente; null para el agente principal de la sesión. */
  id: z.string().min(1).nullable(),
  /** `agent_id` del agente que lo lanzó; null si lo lanzó el agente principal. */
  parent: z.string().min(1).nullable(),
  /** Tipo de agente, por ejemplo `Explore`, `test-runner` o un agente propio. */
  type: z.string().min(1).nullable(),
  /** Rol asignado por la app, por ejemplo `dev-contratos`. */
  role: z.string().min(1).nullable(),
});

export const usageSchema = z.object({
  in: z.number().int().nonnegative(),
  out: z.number().int().nonnegative(),
  cacheRead: z.number().int().nonnegative(),
  cacheWrite: z.number().int().nonnegative(),
  /** Coste estimado en dólares. */
  usd: z.number().nonnegative(),
});

export const agentEventSchema = z.object({
  id: z.string().min(1),
  /** Marca de tiempo ISO 8601. */
  ts: z.iso.datetime(),
  source: eventSourceSchema,
  provider: z.string().min(1),
  workspace: z.string().min(1),
  /** Ruta del proyecto (`cwd` de la sesión). */
  project: z.string().min(1),
  session: z.string().min(1),
  agent: agentRefSchema,
  kind: eventKindSchema,
  /** Resumen corto por reglas fijas, nunca el texto original. */
  summary: z.string().max(280),
  status: eventStatusSchema,
  usage: usageSchema.nullable(),
  durationMs: z.number().int().nonnegative().nullable(),
  model: z.string().min(1).nullable(),
});

export type EventKind = z.infer<typeof eventKindSchema>;
export type EventSource = z.infer<typeof eventSourceSchema>;
export type EventStatus = z.infer<typeof eventStatusSchema>;
export type AgentRef = z.infer<typeof agentRefSchema>;
export type Usage = z.infer<typeof usageSchema>;
export type AgentEvent = z.infer<typeof agentEventSchema>;

export function parseAgentEvent(input: unknown): AgentEvent {
  return agentEventSchema.parse(input);
}
