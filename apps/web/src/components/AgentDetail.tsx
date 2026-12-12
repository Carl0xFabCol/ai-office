import { X } from 'lucide-react';
import { agentLabel, clockTime, formatTokens, formatUsd } from '../live/format.js';
import type { AgentView } from '../live/state.js';
import { ICON } from '../nav.js';

interface Props {
  agent: AgentView;
  parentLabel: string | null;
  onClose: () => void;
}

export function AgentDetail({ agent, parentLabel, onClose }: Props) {
  const active = agent.status === 'active';
  return (
    <section className="panel detail" aria-label="Detalle del agente">
      <header className="panel-head">
        <span className={`status-dot${active ? ' on' : ''}`} aria-hidden />
        <h2>{agentLabel(agent)}</h2>
        <span className="spacer" />
        <button
          type="button"
          className="icon-button"
          title="Cerrar"
          aria-label="Cerrar el detalle"
          onClick={onClose}
        >
          <X {...ICON} />
        </button>
      </header>
      <dl className="facts">
        <dt>Estado</dt>
        <dd className={active ? 'ok' : ''}>{active ? 'Trabajando' : 'Terminado'}</dd>
        <dt>Rol</dt>
        <dd>{agent.role ?? 'Sin rol asignado'}</dd>
        {parentLabel && (
          <>
            <dt>Lanzado por</dt>
            <dd>{parentLabel}</dd>
          </>
        )}
        <dt>Inicio</dt>
        <dd>{clockTime(agent.startedAt)}</dd>
        <dt>Tokens</dt>
        <dd>
          {formatTokens(agent.tokensIn)} entrada · {formatTokens(agent.tokensOut)} salida
        </dd>
        <dt>Coste</dt>
        <dd>{formatUsd(agent.usd)}</dd>
        <dt>Pasos</dt>
        <dd>
          {agent.steps}
          {agent.errors > 0 && <span className="danger"> · {agent.errors} con error</span>}
        </dd>
      </dl>
      <h3>Últimos pasos</h3>
      <ol className="steps">
        {agent.recent.map((step) => (
          <li key={step.id} className={step.status === 'ok' ? undefined : step.status}>
            <span className="time">{clockTime(step.ts)}</span>
            <span>{step.summary}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
