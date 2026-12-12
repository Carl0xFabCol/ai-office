import { z } from 'zod';

/**
 * Control de sesiones desde el panel: lanzar Claude Code en un proyecto, escribirle,
 * interrumpirlo y responder a sus peticiones de permiso.
 */

/** `starting`: arrancando; `working`: con un turno en curso; `idle`: espera tu mensaje. */
export type ManagedStatus = 'starting' | 'working' | 'idle' | 'stopped' | 'error';

/** Modos de permisos que se ofrecen en el panel. */
export const PERMISSION_MODES = ['default', 'acceptEdits', 'plan'] as const;
export type ControlPermissionMode = (typeof PERMISSION_MODES)[number];

export const PERMISSION_MODE_LABEL: Record<ControlPermissionMode, string> = {
  default: 'Preguntar antes de cada herramienta',
  acceptEdits: 'Aceptar ediciones, preguntar el resto',
  plan: 'Solo planificar, sin cambios',
};

/** Una sesión lanzada o reanudada desde el panel. */
export interface ManagedSession {
  id: string;
  project: string;
  role: string | null;
  model: string | null;
  permissionMode: ControlPermissionMode;
  status: ManagedStatus;
  error: string | null;
  startedAt: string;
  lastActivity: string;
}

/** Una herramienta que espera tu permiso. */
export interface PermissionRequest {
  id: string;
  sessionId: string;
  tool: string;
  /** Archivo, comando o descripción de la llamada. */
  label: string;
  /** Entrada en JSON, recortada. */
  input: string;
  reason: string | null;
  requestedAt: string;
}

export interface ControlState {
  sessions: ManagedSession[];
  permissions: PermissionRequest[];
}

const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const startSessionSchema = z.object({
  project: z.string().trim().min(1).max(1000),
  prompt: z.string().trim().min(1).max(100_000),
  role: z.string().trim().min(1).max(64).nullable().default(null),
  model: z.string().trim().min(1).max(100).nullable().default(null),
  permissionMode: z.enum(PERMISSION_MODES).default('default'),
});
export type StartSessionInput = z.input<typeof startSessionSchema>;

export const sendMessageSchema = z.object({
  text: z.string().trim().min(1).max(100_000),
  /** Escribir en una copia nueva de la sesión en vez de en la original. */
  fork: z.boolean().default(false),
  permissionMode: z.enum(PERMISSION_MODES).default('default'),
});
export type SendMessageInput = z.input<typeof sendMessageSchema>;

export const permissionDecisionSchema = z.object({
  allow: z.boolean(),
  message: z.string().trim().max(2000).optional(),
});

export const isSessionId = (id: string) => SESSION_ID.test(id);
