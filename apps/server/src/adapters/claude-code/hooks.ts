import { randomUUID } from 'node:crypto';
import type { AgentEvent, AgentRef, EventKind, EventStatus } from '@ai-office/shared';
import { clip, MAX_SUMMARY, summarizeFailure, summarizeTool } from './summarize.js';

/**
 * Traduce el JSON que Claude Code envía en cada hook al formato de evento común.
 * Es el único sitio que conoce los nombres de los hooks de Claude Code.
 *
 * Privacidad: del prompt solo se guarda su longitud; de `last_assistant_message`,
 * `tool_response` y `error`, nada salvo el código de salida.
 */

export interface RoleQuery {
  session: string;
  project: string;
  /** null para el agente principal. */
  agentId: string | null;
  /** `agent_type`: el subagente o el agente con el que se lanzó la sesión (`--agent`). */
  agentType: string | null;
  /** Es el `SessionStart`, cuando se decide el rol de la sesión. */
  starting: boolean;
}

export interface HookContext {
  workspace: string;
  now: () => Date;
  newId?: () => string;
  /** Decide el rol del agente que envía el hook; sin esta función el rol queda vacío. */
  roleFor?: (query: RoleQuery) => string | null;
}

type Raw = Record<string, unknown>;

const str = (raw: Raw, key: string): string | undefined => {
  const value = raw[key];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
};

const num = (raw: Raw, key: string): number | null => {
  const value = raw[key];
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.round(value)
    : null;
};

const obj = (raw: Raw, key: string): Raw => {
  const value = raw[key];
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : {};
};

export class InvalidHookError extends Error {}

interface Mapped {
  kind: EventKind;
  summary: string;
  status?: EventStatus;
  durationMs?: number | null;
  model?: string | null;
}

function mapHook(name: string, raw: Raw, cwd: string | undefined): Mapped | null {
  switch (name) {
    case 'SessionStart': {
      const source = str(raw, 'source') ?? 'startup';
      return {
        kind: 'session.started',
        summary: `Sesión iniciada (${source})`,
        model: str(raw, 'model') ?? null,
      };
    }
    case 'SessionEnd':
      return {
        kind: 'session.ended',
        summary: `Sesión terminada (${str(raw, 'reason') ?? 'other'})`,
      };
    case 'UserPromptSubmit': {
      const length = str(raw, 'prompt')?.length ?? 0;
      return { kind: 'turn.started', summary: `Prompt de ${length} caracteres` };
    }
    case 'Stop':
      return { kind: 'turn.ended', summary: 'Turno terminado' };
    case 'StopFailure':
      return {
        kind: 'error',
        summary: `Error de API: ${str(raw, 'error') ?? 'unknown'}`,
        status: 'error',
      };
    case 'PreToolUse':
      return {
        kind: 'tool.started',
        summary: summarizeTool(str(raw, 'tool_name') ?? 'herramienta', obj(raw, 'tool_input'), cwd),
      };
    case 'PostToolUse':
      return {
        kind: 'tool.finished',
        summary: summarizeTool(str(raw, 'tool_name') ?? 'herramienta', obj(raw, 'tool_input'), cwd),
        durationMs: num(raw, 'duration_ms'),
      };
    case 'PostToolUseFailure': {
      const base = summarizeTool(
        str(raw, 'tool_name') ?? 'herramienta',
        obj(raw, 'tool_input'),
        cwd,
      );
      const failure = summarizeFailure(raw.error, raw.is_interrupt === true);
      return {
        kind: 'tool.finished',
        summary: clip(`${base}: ${failure}`, MAX_SUMMARY),
        status: 'error',
        durationMs: num(raw, 'duration_ms'),
      };
    }
    case 'SubagentStart':
      return {
        kind: 'agent.started',
        summary: `Subagente ${str(raw, 'agent_type') ?? 'sin tipo'} iniciado`,
      };
    case 'SubagentStop':
      return {
        kind: 'agent.ended',
        summary: `Subagente ${str(raw, 'agent_type') ?? 'sin tipo'} terminado`,
      };
    case 'TaskCreated':
      return {
        kind: 'task.created',
        summary: clip(
          `Tarea creada: ${str(raw, 'task_subject') ?? str(raw, 'task_id') ?? ''}`,
          160,
        ),
      };
    case 'TaskCompleted':
      return {
        kind: 'task.completed',
        summary: clip(
          `Tarea completada: ${str(raw, 'task_subject') ?? str(raw, 'task_id') ?? ''}`,
          160,
        ),
      };
    case 'Notification':
      // Solo interesa cuando Claude Code espera una decisión tuya.
      if (str(raw, 'notification_type') === 'permission_prompt') {
        return {
          kind: 'approval.requested',
          summary: 'Claude Code espera tu permiso',
          status: 'pending',
        };
      }
      return null;
    default:
      return null;
  }
}

/** Nombres de hooks que el instalador registra. */
export const SUBSCRIBED_HOOKS = [
  'SessionStart',
  'SessionEnd',
  'UserPromptSubmit',
  'Stop',
  'StopFailure',
  'PreToolUse',
  'PostToolUse',
  'PostToolUseFailure',
  'SubagentStart',
  'SubagentStop',
  'TaskCreated',
  'TaskCompleted',
  'Notification',
] as const;

/** Hooks que admiten `matcher`; en el resto se omite. */
export const HOOKS_WITH_MATCHER = new Set<string>([
  'SessionStart',
  'SessionEnd',
  'StopFailure',
  'PreToolUse',
  'PostToolUse',
  'PostToolUseFailure',
  'SubagentStart',
  'SubagentStop',
  'Notification',
]);

/** Devuelve el evento común, o null si el hook no interesa. Lanza si el JSON no es un hook. */
export function hookToEvent(input: unknown, ctx: HookContext): AgentEvent | null {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new InvalidHookError('El cuerpo debe ser un objeto JSON');
  }
  const raw = input as Raw;
  const name = str(raw, 'hook_event_name');
  const session = str(raw, 'session_id');
  if (!name || !session) {
    throw new InvalidHookError('Faltan hook_event_name o session_id');
  }
  const cwd = str(raw, 'cwd');
  const mapped = mapHook(name, raw, cwd);
  if (!mapped) return null;

  const agentId = str(raw, 'agent_id') ?? null;
  const agentType = str(raw, 'agent_type') ?? null;
  const project = cwd ?? 'desconocido';
  const agent: AgentRef = {
    id: agentId,
    parent: null,
    type: agentType,
    role:
      ctx.roleFor?.({
        session,
        project,
        agentId,
        agentType,
        starting: name === 'SessionStart',
      }) ?? null,
  };

  return {
    id: `evt_${(ctx.newId ?? randomUUID)()}`,
    ts: ctx.now().toISOString(),
    source: 'claude-code-hook',
    provider: 'anthropic',
    workspace: ctx.workspace,
    project,
    session,
    agent,
    kind: mapped.kind,
    summary: clip(mapped.summary, MAX_SUMMARY),
    status: mapped.status ?? 'ok',
    usage: null,
    durationMs: mapped.durationMs ?? null,
    model: mapped.model ?? null,
  };
}

/**
 * Respuesta del hook `SessionStart` que añade contexto a la sesión (el rol y la fase).
 * Es solo información: no bloquea ni cambia permisos.
 */
export function sessionStartResponse(additionalContext: string | null): Record<string, unknown> {
  if (!additionalContext) return {};
  return { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext } };
}
