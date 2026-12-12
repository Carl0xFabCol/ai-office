import { useCallback, useEffect, useState } from 'react';
import { Orchestration } from './views/Orchestration.js';
import { Sessions } from './views/Sessions.js';
import { Settings } from './views/Settings.js';
import { Usage } from './views/Usage.js';
import { EmptyState } from './components/EmptyState.js';
import { formatTokens, formatUsd, projectName } from './live/format.js';
import { latestSessionId } from './live/state.js';
import { useLive, type Connection } from './live/useLive.js';
import { useNow } from './live/useNow.js';

export type Theme = 'dark' | 'light';
type View = 'orchestration' | 'sessions' | 'usage' | 'settings';

const NAV: { id: View; label: string }[] = [
  { id: 'orchestration', label: 'Orquestación' },
  { id: 'sessions', label: 'Sesiones' },
  { id: 'usage', label: 'Consumo' },
  { id: 'settings', label: 'Ajustes' },
];
const LATER = ['Roles', 'Pipeline', 'Tareas'];

const CONNECTION: Record<Connection, { label: string; className: string }> = {
  live: { label: 'En vivo', className: 'pill pill-ok' },
  connecting: { label: 'Conectando', className: 'pill pill-neutral' },
  offline: { label: 'Sin conexión', className: 'pill pill-danger' },
  demo: { label: 'Demostración', className: 'pill pill-neutral' },
};

function initialTheme(): Theme {
  const saved = localStorage.getItem('ai-office.theme');
  if (saved === 'light' || saved === 'dark') return saved;
  return matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

const isDemo = new URLSearchParams(location.search).has('demo');

export function App() {
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [view, setView] = useState<View>('orchestration');
  const [chosenSession, setChosenSession] = useState<string | null>(null);
  const [selectedAgent, setSelectedAgent] = useState<string | null>(null);
  const { state, connection } = useLive(isDemo);
  const now = useNow();

  useEffect(() => {
    localStorage.setItem('ai-office.theme', theme);
    document.documentElement.style.colorScheme = theme;
  }, [theme]);

  // Sin elección del usuario se sigue la sesión con actividad más reciente.
  const sessionId =
    chosenSession && state.sessions[chosenSession] ? chosenSession : latestSessionId(state);
  const session = sessionId ? state.sessions[sessionId] : undefined;

  const openSession = useCallback((id: string) => {
    setChosenSession(id);
    setSelectedAgent(null);
    setView('orchestration');
  }, []);

  const sessions = Object.values(state.sessions).sort((a, b) =>
    a.lastEventAt < b.lastEventAt ? 1 : -1,
  );
  const conn = CONNECTION[connection];

  return (
    <div className={`app ${theme === 'light' ? 't-light' : 't-dark'}`}>
      <nav className="sidebar" aria-label="Secciones">
        <div className="brand">AI Office</div>
        {NAV.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`nav-item${view === item.id ? ' on' : ''}`}
            aria-current={view === item.id ? 'page' : undefined}
            onClick={() => setView(item.id)}
          >
            {item.label}
          </button>
        ))}
        <div className="nav-later">
          {LATER.map((label) => (
            <span key={label} className="nav-item disabled" title="Llega en la fase 3">
              {label} <span className="small">fase 3</span>
            </span>
          ))}
        </div>
      </nav>
      <div className="main">
        <header className="header">
          {sessions.length > 0 ? (
            <label className="session-picker">
              <span className="muted">Sesión</span>
              <select
                value={sessionId ?? ''}
                onChange={(e) => {
                  setChosenSession(e.target.value);
                  setSelectedAgent(null);
                }}
              >
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {projectName(s.project)} · {s.id.slice(0, 8)}
                    {s.endedAt ? ' (terminada)' : ''}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <span className="muted">Sin sesiones</span>
          )}
          {session && (
            <span className="totals">
              <span>{formatTokens(session.tokensIn + session.tokensOut)} tokens</span>
              <span>{formatUsd(session.usd)}</span>
            </span>
          )}
          {session?.pendingApproval && <span className="pill pill-warn">Aprobación pendiente</span>}
          <span className="spacer" />
          <span className={conn.className} role="status">
            <span className="dot" />
            {conn.label}
          </span>
          <button
            type="button"
            className="button"
            onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
          >
            {theme === 'light' ? 'Tema oscuro' : 'Tema claro'}
          </button>
        </header>
        <main className="content">
          {view === 'settings' ? (
            <Settings theme={theme} onTheme={setTheme} demo={isDemo} />
          ) : !sessionId ? (
            <EmptyState offline={connection === 'offline'} />
          ) : view === 'orchestration' ? (
            <Orchestration
              state={state}
              sessionId={sessionId}
              selectedAgent={selectedAgent}
              onSelectAgent={setSelectedAgent}
              now={now}
            />
          ) : view === 'sessions' ? (
            <Sessions state={state} selectedId={sessionId} onOpen={openSession} now={now} />
          ) : (
            <Usage state={state} sessionId={sessionId} onOpenSession={openSession} />
          )}
        </main>
      </div>
    </div>
  );
}
