import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Bot,
  Coins,
  DatabaseZap,
  Info,
  Layers,
} from 'lucide-react';
import { agentLabel, formatTokens, formatUsd, projectName, providerLabel } from '../live/format.js';
import type { LiveState } from '../live/state.js';
import { ICON } from '../nav.js';

interface Row {
  key: string;
  label: string;
  detail: string;
  tokens: number;
  usd: number;
}

function Bars({ rows, onOpen }: { rows: Row[]; onOpen?: (key: string) => void }) {
  const max = Math.max(1, ...rows.map((r) => r.tokens));
  return (
    <ul className="bars">
      {rows.map((row) => (
        <li key={row.key}>
          <span className="bar-label">
            {onOpen ? (
              <button type="button" className="link-button" onClick={() => onOpen(row.key)}>
                {row.label}
              </button>
            ) : (
              row.label
            )}
            <span className="muted small"> {row.detail}</span>
          </span>
          <span className="bar-track">
            <span className="bar-fill" style={{ width: `${(row.tokens / max) * 100}%` }} />
          </span>
          <span className="num">{formatTokens(row.tokens)}</span>
          <span className="num muted">{formatUsd(row.usd)}</span>
        </li>
      ))}
    </ul>
  );
}

interface Props {
  state: LiveState;
  sessionId: string | null;
  onOpenSession: (id: string) => void;
}

export function Usage({ state, sessionId, onOpenSession }: Props) {
  const sessions = Object.values(state.sessions);
  const total = sessions.reduce(
    (acc, s) => ({
      tokensIn: acc.tokensIn + s.tokensIn,
      tokensOut: acc.tokensOut + s.tokensOut,
      cacheRead: acc.cacheRead + s.cacheRead,
      usd: acc.usd + s.usd,
    }),
    { tokensIn: 0, tokensOut: 0, cacheRead: 0, usd: 0 },
  );
  const sessionRows: Row[] = sessions
    .map((s) => ({
      key: s.id,
      label: projectName(s.project),
      detail: providerLabel(s.provider) + ' · ' + s.id.slice(0, 8),
      tokens: s.tokensIn + s.tokensOut,
      usd: s.usd,
    }))
    .sort((a, b) => b.tokens - a.tokens);
  const agentRows: Row[] = Object.values(sessionId ? (state.agents[sessionId] ?? {}) : {})
    .map((a) => ({
      key: a.id,
      label: agentLabel(a),
      detail: a.role ?? '',
      tokens: a.tokensIn + a.tokensOut,
      usd: a.usd,
    }))
    .sort((a, b) => b.tokens - a.tokens);

  return (
    <div className="usage">
      <div className="kpis">
        <div className="kpi">
          <span className="kpi-label">
            <Coins {...ICON} aria-hidden /> Coste registrado
          </span>
          <strong>{formatUsd(total.usd)}</strong>
        </div>
        <div className="kpi">
          <span className="kpi-label">
            <ArrowDownToLine {...ICON} aria-hidden /> Tokens de entrada
          </span>
          <strong>{formatTokens(total.tokensIn)}</strong>
        </div>
        <div className="kpi">
          <span className="kpi-label">
            <ArrowUpFromLine {...ICON} aria-hidden /> Tokens de salida
          </span>
          <strong>{formatTokens(total.tokensOut)}</strong>
        </div>
        <div className="kpi">
          <span className="kpi-label">
            <DatabaseZap {...ICON} aria-hidden /> Leídos de caché
          </span>
          <strong>{formatTokens(total.cacheRead)}</strong>
        </div>
      </div>
      <section className="panel">
        <header className="panel-head">
          <Bot {...ICON} className="panel-icon" aria-hidden />
          <h2>Por agente</h2>
          <span className="muted">sesión seleccionada</span>
        </header>
        {agentRows.length > 0 ? (
          <Bars rows={agentRows} />
        ) : (
          <p className="muted">Sin datos de consumo.</p>
        )}
      </section>
      <section className="panel">
        <header className="panel-head">
          <Layers {...ICON} className="panel-icon" aria-hidden />
          <h2>Por sesión</h2>
        </header>
        <Bars rows={sessionRows} onOpen={onOpenSession} />
      </section>
      <p className="muted small note">
        <Info {...ICON} size={14} aria-hidden /> Solo se suman los tokens y costes que comunica cada
        proveedor. Un importe de cero puede indicar que falta el dato. La telemetría de Claude Code
        puede tardar unos segundos.
      </p>
    </div>
  );
}
