import { agentLabel, formatTokens, timeAgo } from '../live/format.js';
import type { AgentView } from '../live/state.js';

interface Props {
  agents: AgentView[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  now: number;
}

/** Lista de agentes de la sesión: primero los activos y luego los más recientes. */
export function ActivityList({ agents, selectedId, onSelect, now }: Props) {
  const sorted = [...agents].sort((a, b) => {
    if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
    return a.lastEventAt < b.lastEventAt ? 1 : -1;
  });
  return (
    <ul className="activity">
      {sorted.map((agent) => (
        <li key={agent.id}>
          <button
            type="button"
            className={`activity-item${agent.id === selectedId ? ' selected' : ''}`}
            onClick={() => onSelect(agent.id)}
          >
            <span className={`status-dot${agent.status === 'active' ? ' on' : ''}`} aria-hidden />
            <span className="activity-main">
              <span className="activity-name">
                {agentLabel(agent)}
                {agent.role && <span className="muted"> · {agent.role}</span>}
              </span>
              <span className="activity-summary">{agent.lastSummary ?? 'Sin actividad'}</span>
            </span>
            <span className="activity-side">
              <span>{formatTokens(agent.tokensIn + agent.tokensOut)}</span>
              <span className="muted">{timeAgo(agent.lastEventAt, now)}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
