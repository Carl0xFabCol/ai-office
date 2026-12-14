import { Activity, Network, Terminal, TriangleExclamationPoint } from 'lucide-react';
import { useMemo } from 'react';
import { MAIN_AGENT_ID } from '@ai-office/shared';
import { ActivityList } from '../components/ActivityList.js';
import { AgentDetail } from '../components/AgentDetail.js';
import { AgentMap } from '../components/AgentMap.js';
import { OutputLog } from '../components/OutputLog.js';
import { PipelineStrip } from '../components/PipelineStrip.js';
import { agentLabel, providerLabel } from '../live/format.js';
import { ICON } from '../nav.js';
import { projectPhases, type LiveState } from '../live/state.js';

interface Props {
  state: LiveState;
  sessionId: string;
  selectedAgent: string | null;
  onSelectAgent: (id: string | null) => void;
  onOpenPipeline: () => void;
  onApprovePhase: (id: string) => void;
  now: number;
}

export function Orchestration({
  state,
  sessionId,
  selectedAgent,
  onSelectAgent,
  onOpenPipeline,
  onApprovePhase,
  now,
}: Props) {
  const agentsById = state.agents[sessionId];
  const agents = useMemo(() => Object.values(agentsById ?? {}), [agentsById]);
  const events = useMemo(
    () => state.events.filter((e) => e.session === sessionId),
    [state.events, sessionId],
  );
  const selected = selectedAgent ? agentsById?.[selectedAgent] : undefined;
  const parent = selected ? agentsById?.[selected.parentId ?? MAIN_AGENT_ID] : undefined;
  const session = state.sessions[sessionId];
  const phases = projectPhases(state, session?.project ?? null);

  return (
    <div className="orchestration">
      {phases.length > 0 && (
        <PipelineStrip phases={phases} onOpen={onOpenPipeline} onApprove={onApprovePhase} />
      )}
      {session?.pendingApproval && (
        <div className="banner-warn" role="status">
          <TriangleExclamationPoint {...ICON} aria-hidden /> Claude Code está esperando tu
          aprobación en esta sesión.
        </div>
      )}
      <section className="panel map-panel">
        <header className="panel-head">
          <Network {...ICON} className="panel-icon" aria-hidden />
          <h2>Mapa de agentes</h2>
          {session && (
            <span className="pill pill-neutral">Proveedor · {providerLabel(session.provider)}</span>
          )}
          {session?.model && (
            <span className="muted" style={{ overflowWrap: 'anywhere' }}>
              {session.model}
            </span>
          )}
          <span className="muted">
            {agents.filter((a) => a.status === 'active').length} trabajando · {agents.length} en
            total
          </span>
        </header>
        <AgentMap agents={agents} selectedId={selectedAgent} onSelect={onSelectAgent} />
      </section>
      <div className="side">
        {selected ? (
          <AgentDetail
            agent={selected}
            parentLabel={selected.id !== MAIN_AGENT_ID && parent ? agentLabel(parent) : null}
            onClose={() => onSelectAgent(null)}
          />
        ) : (
          <section className="panel">
            <header className="panel-head">
              <Activity {...ICON} className="panel-icon" aria-hidden />
              <h2>Actividad</h2>
            </header>
            <ActivityList
              agents={agents}
              selectedId={selectedAgent}
              onSelect={onSelectAgent}
              now={now}
            />
          </section>
        )}
      </div>
      <section className="panel output">
        <header className="panel-head">
          <Terminal {...ICON} className="panel-icon" aria-hidden />
          <h2>Salida</h2>
          <span className="muted">Resúmenes; el texto completo nunca se guarda</span>
        </header>
        <OutputLog events={events} />
      </section>
    </div>
  );
}
