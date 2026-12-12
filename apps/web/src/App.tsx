import { useCallback, useEffect, useState } from 'react';
import { Orchestration } from './views/Orchestration.js';
import { Pipeline } from './views/Pipeline.js';
import { Roles } from './views/Roles.js';
import { Sessions } from './views/Sessions.js';
import { Settings } from './views/Settings.js';
import { Tasks } from './views/Tasks.js';
import { Usage } from './views/Usage.js';
import { EmptyState } from './components/EmptyState.js';
import { formatTokens, formatUsd, projectName } from './live/format.js';
import { knownProjects, latestSessionId, projectPhases } from './live/state.js';
import { useLive, type Connection } from './live/useLive.js';
import { useNow } from './live/useNow.js';

export type Theme = 'dark' | 'light';
type View = 'orchestration' | 'pipeline' | 'tasks' | 'roles' | 'sessions' | 'usage' | 'settings';

const NAV: { id: View; label: string }[] = [
  { id: 'orchestration', label: 'Orquestación' },
  { id: 'pipeline', label: 'Pipeline' },
  { id: 'tasks', label: 'Tareas' },
  { id: 'roles', label: 'Roles' },
  { id: 'sessions', label: 'Sesiones' },
  { id: 'usage', label: 'Consumo' },
  { id: 'settings', label: 'Ajustes' },
];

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
  const [chosenProject, setChosenProject] = useState<string | null>(null);
  const { state, connection, actions } = useLive(isDemo);
  const now = useNow();

  useEffect(() => {
    localStorage.setItem('ai-office.theme', theme);
    document.documentElement.style.colorScheme = theme;
  }, [theme]);

  // Sin elección del usuario se sigue la sesión con actividad más reciente.
  const sessionId =
    chosenSession && state.sessions[chosenSession] ? chosenSession : latestSessionId(state);
  const session = sessionId ? state.sessions[sessionId] : undefined;
  // Roles, pipeline y tareas trabajan sobre el proyecto de la sesión, salvo que elijas otro.
  const sessionProject = session && session.project !== 'desconocido' ? session.project : null;
  const project = chosenProject ?? sessionProject ?? state.phases[0]?.project ?? null;
  const phases = projectPhases(state, project);
  const waitingPhase = projectPhases(state, sessionProject).find((p) => p.awaitingApproval);
  const approvePhase = useCallback(
    (id: string) => void actions.approvePhase(id).catch(() => undefined),
    [actions],
  );

  const openSession = useCallback((id: string) => {
    setChosenSession(id);
    setChosenProject(null);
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
        {waitingPhase && (
          <button
            type="button"
            className="nav-alert pill pill-warn"
            onClick={() => setView('pipeline')}
          >
            <span className="dot" /> {waitingPhase.name}: aprobar
          </button>
        )}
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
                  setChosenProject(null);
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
          {waitingPhase && !session?.pendingApproval && (
            <span className="pill pill-warn">Fase {waitingPhase.name}: aprobación pendiente</span>
          )}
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
          ) : view === 'roles' ? (
            <Roles
              roles={state.roles}
              project={project}
              projects={knownProjects(state)}
              onProject={setChosenProject}
              actions={actions}
            />
          ) : view === 'pipeline' ? (
            <Pipeline
              project={project}
              projects={knownProjects(state)}
              onProject={setChosenProject}
              phases={phases}
              actions={actions}
            />
          ) : view === 'tasks' ? (
            <Tasks tasks={state.tasks} phases={state.phases} project={project} now={now} />
          ) : !sessionId ? (
            <EmptyState offline={connection === 'offline'} />
          ) : view === 'orchestration' ? (
            <Orchestration
              state={state}
              sessionId={sessionId}
              selectedAgent={selectedAgent}
              onSelectAgent={setSelectedAgent}
              onOpenPipeline={() => setView('pipeline')}
              onApprovePhase={approvePhase}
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
