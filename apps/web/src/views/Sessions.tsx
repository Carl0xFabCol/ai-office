import { Hourglass, Layers, MessagesSquare } from 'lucide-react';
import { formatTokens, formatUsd, projectName, providerLabel, timeAgo } from '../live/format.js';
import type { LiveState } from '../live/state.js';
import { ICON } from '../nav.js';

interface Props {
  state: LiveState;
  selectedId: string | null;
  onOpen: (id: string) => void;
  onConversation: (id: string, project: string) => void;
  now: number;
}

export function Sessions({ state, selectedId, onOpen, onConversation, now }: Props) {
  const sessions = Object.values(state.sessions).sort((a, b) =>
    a.lastEventAt < b.lastEventAt ? 1 : -1,
  );
  return (
    <section className="panel">
      <header className="panel-head">
        <Layers {...ICON} className="panel-icon" aria-hidden />
        <h2>Sesiones</h2>
        <span className="muted">{sessions.length}</span>
      </header>
      <table className="table">
        <thead>
          <tr>
            <th>Proyecto</th>
            <th>Estado</th>
            <th>Agentes</th>
            <th>Proveedor y modelo</th>
            <th className="num">Tokens</th>
            <th className="num">Coste</th>
            <th>Última actividad</th>
            <th>
              <span className="visually-hidden">Conversación</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {sessions.map((s) => {
            const agents = Object.values(state.agents[s.id] ?? {});
            const working = agents.filter((a) => a.status === 'active').length;
            return (
              <tr key={s.id} className={s.id === selectedId ? 'selected' : ''}>
                <td>
                  <button type="button" className="link-button" onClick={() => onOpen(s.id)}>
                    {projectName(s.project)}
                  </button>
                  <div className="muted mono small">{s.id.slice(0, 8)}</div>
                </td>
                <td>
                  {s.pendingApproval ? (
                    <span className="pill pill-warn">
                      <Hourglass size={12} strokeWidth={2} aria-hidden /> Aprobación
                    </span>
                  ) : s.endedAt ? (
                    <span className="pill pill-neutral">Terminada</span>
                  ) : (
                    <span className="pill pill-ok">
                      <span className="dot" /> Activa
                    </span>
                  )}
                </td>
                <td>
                  {agents.length}
                  {working > 0 && <span className="ok"> · {working} trabajando</span>}
                </td>
                <td>
                  {providerLabel(s.provider)}
                  <div className="muted small">{s.model ?? '—'}</div>
                </td>
                <td className="num">{formatTokens(s.tokensIn + s.tokensOut)}</td>
                <td className="num">{formatUsd(s.usd)}</td>
                <td className="muted">{timeAgo(s.lastEventAt, now)}</td>
                <td>
                  {s.project !== 'desconocido' && !s.id.endsWith('-exec') && (
                    <button
                      type="button"
                      className="button button-sm button-ghost"
                      title="Ver la conversación completa"
                      onClick={() => onConversation(s.id, s.project)}
                    >
                      <MessagesSquare size={14} strokeWidth={1.75} aria-hidden /> Conversación
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
