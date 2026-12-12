import { randomUUID } from 'node:crypto';
import type { AgentEvent } from '@ai-office/shared';
import { clip, MAX_SUMMARY } from './summarize.js';

/**
 * Traduce los eventos de OpenTelemetry (OTLP/HTTP en JSON) que exporta Claude Code
 * al formato común. Solo se usan `api_request` (tokens y coste) y `api_error`.
 * El resto de eventos de telemetría ya llega por los hooks.
 */

export interface OtlpContext {
  workspace: string;
  now: () => Date;
  newId?: () => string;
  /** Ruta del proyecto de una sesión conocida; OpenTelemetry no la envía. */
  projectForSession: (sessionId: string) => string | undefined;
}

interface AnyValue {
  stringValue?: string;
  intValue?: string | number;
  doubleValue?: number;
  boolValue?: boolean;
}
interface KeyValue {
  key: string;
  value?: AnyValue;
}
interface LogRecord {
  timeUnixNano?: string | number;
  body?: AnyValue;
  attributes?: KeyValue[];
}
interface LogsPayload {
  resourceLogs?: {
    resource?: { attributes?: KeyValue[] };
    scopeLogs?: { logRecords?: LogRecord[] }[];
  }[];
}

type Attrs = Map<string, string | number | boolean>;

function toAttrs(list: KeyValue[] | undefined, into: Attrs = new Map()): Attrs {
  for (const kv of list ?? []) {
    const v = kv.value;
    if (!v) continue;
    if (v.stringValue !== undefined) into.set(kv.key, v.stringValue);
    else if (v.intValue !== undefined) into.set(kv.key, Number(v.intValue));
    else if (v.doubleValue !== undefined) into.set(kv.key, v.doubleValue);
    else if (v.boolValue !== undefined) into.set(kv.key, v.boolValue);
  }
  return into;
}

const s = (a: Attrs, key: string): string | null => {
  const v = a.get(key);
  return typeof v === 'string' && v.length > 0 ? v : null;
};
const n = (a: Attrs, key: string): number => {
  const v = a.get(key);
  const value = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  return Number.isFinite(value) && value >= 0 ? value : 0;
};

function eventName(record: LogRecord, attrs: Attrs): string | null {
  const name = s(attrs, 'event.name') ?? record.body?.stringValue ?? null;
  return name ? name.replace(/^claude_code\./, '') : null;
}

function timestamp(record: LogRecord, attrs: Attrs, now: Date): string {
  const iso = s(attrs, 'event.timestamp');
  if (iso && !Number.isNaN(Date.parse(iso))) return new Date(iso).toISOString();
  if (record.timeUnixNano !== undefined) {
    const ms = Number(BigInt(record.timeUnixNano) / 1_000_000n);
    if (ms > 0) return new Date(ms).toISOString();
  }
  return now.toISOString();
}

export function otlpLogsToEvents(payload: unknown, ctx: OtlpContext): AgentEvent[] {
  const events: AgentEvent[] = [];
  const body = (payload ?? {}) as LogsPayload;
  for (const resourceLog of body.resourceLogs ?? []) {
    const resourceAttrs = toAttrs(resourceLog.resource?.attributes);
    for (const scopeLog of resourceLog.scopeLogs ?? []) {
      for (const record of scopeLog.logRecords ?? []) {
        const attrs = toAttrs(record.attributes, new Map(resourceAttrs));
        const name = eventName(record, attrs);
        if (name !== 'api_request' && name !== 'api_error') continue;
        const session = s(attrs, 'session.id');
        if (!session) continue;

        const model = s(attrs, 'model');
        const base = {
          id: `evt_${(ctx.newId ?? randomUUID)()}`,
          ts: timestamp(record, attrs, ctx.now()),
          source: 'claude-code-otel' as const,
          provider: 'anthropic',
          workspace: ctx.workspace,
          project: ctx.projectForSession(session) ?? 'desconocido',
          session,
          agent: {
            id: s(attrs, 'agent_id'),
            parent: s(attrs, 'parent_agent_id'),
            type: s(attrs, 'agent.name'),
            role: null,
          },
          model,
        };

        if (name === 'api_request') {
          const tokensIn = Math.round(n(attrs, 'input_tokens'));
          const tokensOut = Math.round(n(attrs, 'output_tokens'));
          events.push({
            ...base,
            kind: 'usage',
            summary: clip(
              `${model ?? 'modelo'}: ${tokensIn} entrada, ${tokensOut} salida`,
              MAX_SUMMARY,
            ),
            status: 'ok',
            usage: {
              in: tokensIn,
              out: tokensOut,
              cacheRead: Math.round(n(attrs, 'cache_read_tokens')),
              cacheWrite: Math.round(n(attrs, 'cache_creation_tokens')),
              usd: n(attrs, 'cost_usd'),
            },
            durationMs: Math.round(n(attrs, 'duration_ms')),
          });
        } else {
          const code = attrs.get('status_code');
          events.push({
            ...base,
            kind: 'error',
            summary: `Error de API${code !== undefined ? ` (HTTP ${code})` : ''}`,
            status: 'error',
            usage: null,
            durationMs: Math.round(n(attrs, 'duration_ms')) || null,
          });
        }
      }
    }
  }
  return events;
}
