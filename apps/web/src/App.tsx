import { Activity as ViewActivity, lazy, Suspense, useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Bot,
  Coins,
  Moon,
  ShieldQuestion,
  Sun,
  Wallet,
  TriangleExclamationPoint,
} from 'lucide-react';
import { Factory } from './views/Factory.js';
import { Pipeline } from './views/Pipeline.js';
import { Roles } from './views/Roles.js';
import { Sessions } from './views/Sessions.js';
import { useBudgetNotifications } from './live/budget.js';
import { demoSettings, serverSettings } from './live/settings.js';
import { Tasks } from './views/Tasks.js';
import { Usage } from './views/Usage.js';
import { EmptyState } from './components/EmptyState.js';
import { OfflineBanner } from './components/OfflineBanner.js';
import { formatTokens, formatUsd, projectName, providerLabel } from './live/format.js';
import { demoControl, serverControl } from './live/control.js';
import { demoHistory, serverHistory } from './live/history.js';
import { knownProjects, latestSessionId, projectPhases } from './live/state.js';
import { useLive, type Connection } from './live/useLive.js';
import { useNow } from './live/useNow.js';
import { GUIDE, ICON, NAV, NAV_BY_ID, type NavItem, type View } from './nav.js';

export type Theme = 'dark' | 'light';
const Guide = lazy(() => import('./views/Guide.js').then((m) => ({ default: m.Guide })));
const Projects = lazy(() => import('./views/Projects.js').then((m) => ({ default: m.Projects })));
const Settings = lazy(() => import('./views/Settings.js').then((m) => ({ default: m.Settings })));
const Orchestration = lazy(() =>
  import('./views/Orchestration.js').then((m) => ({ default: m.Orchestration })),
);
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
const history = isDemo ? demoHistory : serverHistory;
const control = isDemo ? demoControl : serverControl;

export function App() {
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [view, setView] = useState<View>('factory');
  const [chosenSession, setChosenSession] = useState<string | null>(null);
  const [selectedAgent, setSelectedAgent] = useState<string | null>(null);
  const [chosenProject, setChosenProject] = useState<string | null>(null);
  // Navegación de la sección Proyectos: proyecto y conversación abiertos.
  const [browseProject, setBrowseProject] = useState<string | null>(null);
  const [browseSession, setBrowseSession] = useState<string | null>(null);
  const { state, connection, actions, reconnect } = useLive(isDemo);
  const now = useNow();
  useBudgetNotifications(state.budget);
  const budgetOver = state.budget.dailyExceeded || state.budget.sessionsOver.length > 0;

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

  /** Elegir un proyecto también lo elige para Roles, Pipeline y Tareas. */
  const browseTo = useCallback((path: string | null) => {
    setBrowseProject(path);
    setBrowseSession(null);
    if (path) setChosenProject(path);
  }, []);

  const openConversation = useCallback((id: string, path: string) => {
    setBrowseProject(path);
    setBrowseSession(id);
    setChosenProject(path);
    setView('projects');
  }, []);

  const waitingPermission = state.control.permissions[0];

  const sessions = Object.values(state.sessions).sort((a, b) =>
    a.lastEventAt < b.lastEventAt ? 1 : -1,
  );
  const conn = CONNECTION[connection];

  return (
    <div className={`app ${theme === 'light' ? 't-light' : 't-dark'}`}>
      <nav className="sidebar" aria-label="Secciones">
        <div className="brand">
          <span className="brand-mark" aria-hidden>
            <Bot size={16} strokeWidth={1.75} />
          </span>
          AI Office V2
        </div>
        {NAV.map((item) => (
          <NavButton key={item.id} item={item} current={view} onSelect={setView} />
        ))}
        {waitingPermission && (
          <button
            type="button"
            className="nav-alert pill pill-warn"
            onClick={() => {
              const managed = state.control.sessions.find(
                (s) => s.id === waitingPermission.sessionId,
              );
              if (managed) openConversation(managed.id, managed.project);
            }}
          >
            <ShieldQuestion {...ICON} size={14} aria-hidden />
            {state.control.permissions.length === 1
              ? '1 permiso pendiente'
              : `${state.control.permissions.length} permisos pendientes`}
          </button>
        )}
        {waitingPhase && (
          <button
            type="button"
            className="nav-alert pill pill-warn"
            onClick={() => setView('pipeline')}
          >
            <TriangleExclamationPoint {...ICON} size={14} aria-hidden /> {waitingPhase.name}:
            aprobar
          </button>
        )}
        <span className="spacer" />
        <NavButton item={GUIDE} current={view} onSelect={setView} />
      </nav>
      <div className="main">
        <header className="header">
          {view === 'factory' ? (
            <strong>Espacio de desarrollo</strong>
          ) : sessions.length > 0 ? (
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
                    {projectName(s.project)} · {providerLabel(s.provider)} · {s.id.slice(0, 8)}
                    {s.endedAt ? ' (terminada)' : ''}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <span className="muted">Sin sesiones</span>
          )}
          {view !== 'factory' && session && (
            <span className="totals">
              <span>
                <Activity {...ICON} size={14} aria-hidden />
                {formatTokens(session.tokensIn + session.tokensOut)} tokens
              </span>
              <span>
                <Coins {...ICON} size={14} aria-hidden />
                {formatUsd(session.usd)}
              </span>
            </span>
          )}
          {session?.pendingApproval && <span className="pill pill-warn">Aprobación pendiente</span>}
          {waitingPhase && !session?.pendingApproval && (
            <span className="pill pill-warn">Fase {waitingPhase.name}: aprobación pendiente</span>
          )}
          {budgetOver && (
            <button
              type="button"
              className="pill pill-warn pill-button"
              title="Ver los límites de presupuesto"
              onClick={() => setView('settings')}
            >
              <Wallet {...ICON} size={14} aria-hidden />
              {state.budget.dailyExceeded
                ? `Presupuesto diario superado: ${formatUsd(state.budget.todayUsd)}`
                : `${state.budget.sessionsOver.length} ${state.budget.sessionsOver.length === 1 ? 'sesión supera' : 'sesiones superan'} su presupuesto`}
            </button>
          )}
          <span className="spacer" />
          <span className={conn.className} role="status">
            <span className="dot" />
            {conn.label}
          </span>
          <button
            type="button"
            className="icon-button"
            title={theme === 'light' ? 'Tema oscuro' : 'Tema claro'}
            aria-label={theme === 'light' ? 'Cambiar a tema oscuro' : 'Cambiar a tema claro'}
            onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
          >
            {theme === 'light' ? <Moon {...ICON} /> : <Sun {...ICON} />}
          </button>
        </header>
        {connection === 'offline' && <OfflineBanner onRetry={reconnect} />}
        {/* Conservar el borrador en memoria y suspender sus efectos al cambiar de sección. */}
        <ViewActivity mode={view === 'factory' ? 'visible' : 'hidden'}>
          <main className="content">
            <PageTitle item={NAV_BY_ID.factory} />
            <Factory
              demo={isDemo}
              projects={knownProjects(state)}
              roles={state.roles}
              openClaude={(path) => {
                setBrowseProject(path);
                setBrowseSession(null);
                setView('projects');
              }}
            />
          </main>
        </ViewActivity>
        {view !== 'factory' && (
          <main className="content" key={view}>
            {view !== 'guide' && <PageTitle item={NAV_BY_ID[view]} />}
            <Suspense fallback={<p role="status">Cargando sección…</p>}>
              {view === 'projects' ? (
                <Projects
                  demo={isDemo}
                  history={history}
                  control={control}
                  controlState={state.control}
                  conversationTicks={state.conversationTicks}
                  roles={state.roles}
                  project={browseProject}
                  sessionId={browseSession}
                  onProject={browseTo}
                  onSession={setBrowseSession}
                  onOpenSettings={() => setView('settings')}
                  now={now}
                />
              ) : view === 'guide' ? (
                <Guide demo={isDemo} onNavigate={setView} />
              ) : view === 'settings' ? (
                <Settings
                  theme={theme}
                  onTheme={setTheme}
                  demo={isDemo}
                  history={history}
                  settings={isDemo ? demoSettings : serverSettings}
                  budget={state.budget}
                />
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
                <EmptyState offline={connection === 'offline'} onGuide={() => setView('guide')} />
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
                <Sessions
                  state={state}
                  selectedId={sessionId}
                  onOpen={openSession}
                  onConversation={openConversation}
                  now={now}
                />
              ) : (
                <Usage state={state} sessionId={sessionId} onOpenSession={openSession} />
              )}
            </Suspense>
          </main>
        )}
      </div>
    </div>
  );
}

function NavButton({
  item,
  current,
  onSelect,
}: {
  item: NavItem;
  current: View;
  onSelect: (view: View) => void;
}) {
  const on = current === item.id;
  const Icon = item.icon;
  return (
    <button
      type="button"
      className={`nav-item${on ? ' on' : ''}`}
      aria-current={on ? 'page' : undefined}
      onClick={() => onSelect(item.id)}
    >
      <Icon {...ICON} aria-hidden />
      <span>{item.label}</span>
    </button>
  );
}

function PageTitle({ item }: { item: NavItem }) {
  const Icon = item.icon;
  return (
    <div className="page-title">
      <Icon size={18} strokeWidth={1.75} aria-hidden />
      <h1>{item.label}</h1>
    </div>
  );
}
