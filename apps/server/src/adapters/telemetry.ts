import { randomUUID } from 'node:crypto';
import type { AgentEvent, Usage } from '@ai-office/shared';

interface Operation {
  project: string;
  provider: string;
  model: string;
  image?: boolean;
}

export type StartTelemetry = (operation: Operation) => {
  onUsage: (usage: unknown, model?: string) => void;
  finish: (ok: boolean) => void;
};

function fields(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

function count(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

/** Chat Completions, Images, Anthropic Messages, Codex App Server y ACP. */
export function normalizeUsage(raw: unknown): Usage | null {
  const u = fields(raw);
  const input = count(u.prompt_tokens ?? u.input_tokens ?? u.inputTokens);
  const output = count(u.completion_tokens ?? u.output_tokens ?? u.outputTokens);
  const details = fields(u.prompt_tokens_details ?? u.input_tokens_details);
  const read = count(
    u.cache_read_input_tokens ?? u.cachedInputTokens ?? u.cachedReadTokens ?? details.cached_tokens,
  );
  const write = count(
    u.cache_creation_input_tokens ?? u.cachedWriteTokens ?? details.cache_write_tokens,
  );
  // ACP informa el coste como { amount, currency }.
  const acpCost = fields(u.cost);
  const cost =
    acpCost.currency === 'USD'
      ? acpCost.amount
      : typeof u.cost === 'object'
        ? undefined
        : (u.cost ?? u.cost_usd);
  const usd = typeof cost === 'number' && Number.isFinite(cost) && cost >= 0 ? cost : undefined;
  if ([input, output, read, write, usd].every((v) => v === undefined)) return null;
  // La caché y el razonamiento ya están incluidos en los totales de OpenAI y Codex.
  return {
    in: input ?? 0,
    out: output ?? 0,
    cacheRead: read ?? 0,
    cacheWrite: write ?? 0,
    usd: usd ?? 0,
  };
}

/** Una sesión por intento, incluso si hay varios pasos en paralelo o se reutiliza el hilo. */
export function executorTelemetry(
  workspace: string,
  now: () => Date,
  ingest: (batch: AgentEvent[]) => void,
  onFailure: () => void,
) {
  const active = new Set<(ok: boolean) => void>();
  const publish = (batch: AgentEvent[]) => {
    try {
      ingest(batch);
    } catch {
      // Un fallo de telemetría no debe interrumpir una entrega.
      onFailure();
    }
  };
  const start: StartTelemetry = ({ project, provider, model, image }) => {
    const started = now();
    const session = randomUUID() + '-exec';
    const type = image ? 'Imagen de proyecto' : 'Paso de entrega';
    let usage: Usage | null = null;
    const event = (kind: AgentEvent['kind'], summary: string, date: Date): AgentEvent => ({
      id: 'evt_' + randomUUID(),
      workspace,
      project,
      provider,
      session,
      kind,
      summary,
      source: 'executor',
      ts: date.toISOString(),
      agent: { id: null, parent: null, role: null, type },
      model: model || null,
      status: 'ok',
      durationMs: null,
      usage: null,
    });
    publish([event('session.started', type + ' en curso', started)]);
    const finish = (ok: boolean) => {
      if (!active.delete(finish)) return;
      const end = now();
      const batch: AgentEvent[] = [];
      if (usage)
        batch.push({ ...event('usage', 'Consumo comunicado por el proveedor', end), usage });
      const result = ok
        ? image
          ? 'Imagen generada'
          : 'Paso completado'
        : type + ' · error o interrupción';
      batch.push({
        ...event('session.ended', result + (usage ? '' : ' · sin datos de consumo'), end),
        status: ok ? 'ok' : 'error',
        durationMs: Math.max(0, end.getTime() - started.getTime()),
      });
      publish(batch);
    };
    active.add(finish);
    return {
      finish,
      onUsage(raw, resolvedModel) {
        // Codex puede enviar varias actualizaciones acumuladas para un mismo turno.
        usage = normalizeUsage(raw) ?? usage;
        if (typeof resolvedModel === 'string' && resolvedModel.trim())
          model = resolvedModel.trim().slice(0, 128);
      },
    };
  };
  return { start, close: () => active.forEach((finish) => finish(false)) };
}
