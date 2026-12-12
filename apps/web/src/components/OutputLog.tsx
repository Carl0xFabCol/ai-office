import type { AgentEvent } from '@ai-office/shared';
import { clockTime } from '../live/format.js';

const KIND_LABEL: Record<AgentEvent['kind'], string> = {
  'session.started': 'sesión',
  'session.ended': 'sesión',
  'turn.started': 'turno',
  'turn.ended': 'turno',
  'agent.started': 'agente',
  'agent.ended': 'agente',
  'tool.started': 'herramienta',
  'tool.finished': 'herramienta',
  'task.created': 'tarea',
  'task.completed': 'tarea',
  usage: 'consumo',
  'approval.requested': 'aprobación',
  error: 'error',
};

/** Consola de salida: los últimos eventos de la sesión, del más antiguo al más nuevo. */
export function OutputLog({ events, limit = 40 }: { events: AgentEvent[]; limit?: number }) {
  const shown = events
    .filter((e) => e.kind !== 'usage')
    .slice(0, limit)
    .reverse();
  return (
    <ol className="log" aria-live="polite">
      {shown.map((event) => (
        <li key={event.id} className={event.status === 'ok' ? undefined : event.status}>
          <span className="time">{clockTime(event.ts)}</span>
          <span className="kind">{KIND_LABEL[event.kind]}</span>
          <span className="text">{event.summary}</span>
        </li>
      ))}
    </ol>
  );
}
