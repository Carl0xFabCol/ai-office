import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { AgentEvent, AgentRef, ImportResult } from '@ai-office/shared';
import {
  contentBlocks,
  firstUserText,
  isMain,
  parseLines,
  sessionFiles,
  type Entry,
} from './history.js';
import { clip, MAX_SUMMARY, summarizeTool } from './summarize.js';

/**
 * Importa sesiones pasadas desde los transcripts JSONL de Claude Code y las convierte en
 * eventos del formato común. Igual que con los hooks, solo se guardan resúmenes por reglas
 * fijas y números: del prompt, su longitud; de las herramientas, el resumen de siempre.
 *
 * Es idempotente: cada evento tiene un id derivado de la sesión y de la entrada del
 * transcript, así que importar dos veces no duplica nada.
 *
 * Coste: si el transcript trae `cost-state` se usa ese total; si no, queda en 0 (los
 * tokens sí se importan).
 */

const MAIN: AgentRef = { id: null, parent: null, type: null, role: null };

const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
const count = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : 0;

function eventId(session: string, key: string): string {
  return `evt_imp_${createHash('sha1').update(`${session}:${key}`).digest('hex').slice(0, 24)}`;
}

export interface TranscriptOptions {
  session: string;
  workspace: string;
}

/** Eventos de un transcript, en orden cronológico. Vacío si no se conoce el proyecto. */
export function transcriptToEvents(entries: Entry[], options: TranscriptOptions): AgentEvent[] {
  const { session, workspace } = options;
  let project: string | null = null;
  let relocated: string | null = null;
  let firstTs: string | null = null;
  let lastTs: string | null = null;
  let totalUsd: number | null = null;
  let firstModel: string | null = null;

  // Resultados de herramientas con error, por id de la llamada.
  const failed = new Set<string>();
  for (const e of entries) {
    if (e.type !== 'user' || !isMain(e)) continue;
    for (const block of contentBlocks(e.message)) {
      const b = block as { type?: string; tool_use_id?: unknown; is_error?: unknown };
      if (b.type === 'tool_result' && b.is_error === true && str(b.tool_use_id)) {
        failed.add(b.tool_use_id as string);
      }
    }
  }

  const steps: AgentEvent[] = [];
  const usage = new Map<string, { ts: string; model: string | null; u: Record<string, unknown> }>();
  const base = (key: string, ts: string) => ({
    id: eventId(session, key),
    ts,
    source: 'claude-code-import' as const,
    provider: 'anthropic',
    workspace,
    session,
    agent: MAIN,
    usage: null,
    durationMs: null,
    model: null,
  });

  entries.forEach((e, index) => {
    if (e.type === 'relocated') relocated = str(e.relocatedCwd) ?? relocated;
    if (e.type === 'cost-state' && typeof e.totalCostUSD === 'number') totalUsd = e.totalCostUSD;
    const ts = str(e.timestamp);
    if (!ts || Number.isNaN(Date.parse(ts))) return;
    const iso = new Date(ts).toISOString();
    project ??= str(e.cwd);
    firstTs ??= iso;
    if (!lastTs || iso > lastTs) lastTs = iso;
    if (!isMain(e)) return;
    const key = str(e.uuid) ?? `linea-${index}`;

    if (e.type === 'user' && e.isCompactSummary !== true) {
      const text = firstUserText(e);
      if (text !== null) {
        steps.push({
          ...base(`${key}:prompt`, iso),
          project: '',
          kind: 'turn.started',
          summary: `Prompt de ${text.length} caracteres`,
          status: 'ok',
        });
      }
    }

    if (e.type === 'assistant') {
      const message = e.message as { id?: unknown; model?: unknown; usage?: unknown } | null;
      const model =
        str(message?.model) && message?.model !== '<synthetic>' ? str(message?.model) : null;
      firstModel ??= model;
      const id = str(message?.id) ?? key;
      if (message?.usage && typeof message.usage === 'object') {
        usage.set(id, { ts: iso, model, u: message.usage as Record<string, unknown> });
      }
      contentBlocks(e.message).forEach((block, i) => {
        const b = block as { type?: string; id?: unknown; name?: unknown; input?: unknown };
        if (b.type !== 'tool_use' || !str(b.name)) return;
        const input =
          b.input && typeof b.input === 'object' ? (b.input as Record<string, unknown>) : {};
        steps.push({
          ...base(`${key}:tool:${str(b.id) ?? i}`, iso),
          project: '',
          kind: 'tool.finished',
          summary: summarizeTool(b.name as string, input, project ?? undefined),
          status: str(b.id) && failed.has(b.id as string) ? 'error' : 'ok',
        });
      });
    }
  });

  // TypeScript no ve las asignaciones hechas dentro de `forEach`.
  const where = (relocated ?? project) as string | null;
  const first = firstTs as string | null;
  const last = lastTs as string | null;
  if (where === null || first === null || last === null) return [];
  const finalProject: string = where;

  for (const [id, { ts, model, u }] of usage) {
    steps.push({
      ...base(`usage:${id}`, ts),
      project: '',
      kind: 'usage',
      summary: 'Petición al modelo (historial)',
      status: 'ok',
      usage: {
        in: count(u.input_tokens),
        out: count(u.output_tokens),
        cacheRead: count(u.cache_read_input_tokens),
        cacheWrite: count(u.cache_creation_input_tokens),
        usd: 0,
      },
      model,
    });
  }
  if (totalUsd !== null && totalUsd > 0) {
    steps.push({
      ...base('cost-total', last),
      project: '',
      kind: 'usage',
      summary: 'Coste total registrado en el historial',
      status: 'ok',
      usage: { in: 0, out: 0, cacheRead: 0, cacheWrite: 0, usd: totalUsd },
    });
  }

  const all: AgentEvent[] = [
    {
      ...base('start', first),
      project: '',
      kind: 'session.started',
      summary: 'Sesión importada del historial',
      status: 'ok',
      model: firstModel,
    },
    ...steps,
    {
      ...base('end', last),
      project: '',
      kind: 'session.ended',
      summary: 'Fin de la sesión importada',
      status: 'ok',
    },
  ];
  return all
    .map((event): AgentEvent => ({
      ...event,
      project: finalProject,
      summary: clip(event.summary, MAX_SUMMARY),
    }))
    .sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));
}

export interface ImportOptions {
  claudeDir: string;
  workspace: string;
  /** La sesión ya tiene eventos de los hooks o de OpenTelemetry: no se importa. */
  isLive: (session: string) => boolean;
  /** Guarda los eventos y devuelve cuántos eran nuevos. */
  store: (events: AgentEvent[]) => number;
}

export function importHistory(options: ImportOptions): ImportResult {
  const result: ImportResult = { files: 0, sessions: 0, events: 0, skipped: 0 };
  for (const file of sessionFiles(options.claudeDir)) {
    result.files++;
    if (options.isLive(file.id)) {
      result.skipped++;
      continue;
    }
    let entries: Entry[];
    try {
      entries = parseLines(readFileSync(file.path, 'utf8'));
    } catch {
      continue;
    }
    const events = transcriptToEvents(entries, { session: file.id, workspace: options.workspace });
    if (events.length === 0) continue;
    const added = options.store(events);
    if (added > 0) {
      result.sessions++;
      result.events += added;
    }
  }
  return result;
}
