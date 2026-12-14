import { useCallback, useState } from 'react';
import { usePolling } from '../live/usePolling.js';
import {
  ChevronRight,
  FolderGit2,
  FolderOpen,
  GitBranch,
  Layers,
  Plus,
  RefreshCw,
  Search,
} from 'lucide-react';
import type { ControlState, HistoryProject, HistorySession, Role } from '@ai-office/shared';
import { isLive, ManagedPill } from '../components/Composer.js';
import { NewSession } from '../components/NewSession.js';
import type { ControlClient } from '../live/control.js';
import { Conversation } from '../components/Conversation.js';
import { OpenPill } from '../components/OpenPill.js';
import { formatTokens, formatUsd, projectName, timeAgo } from '../live/format.js';
import type { HistoryClient } from '../live/history.js';
import { ICON } from '../nav.js';
import { ArtPanel, useArt } from './ProjectArt.js';

interface Props {
  demo: boolean;
  history: HistoryClient;
  control: ControlClient;
  controlState: ControlState;
  conversationTicks: Record<string, number>;
  roles: Role[];
  project: string | null;
  sessionId: string | null;
  onProject: (path: string | null) => void;
  onSession: (id: string | null) => void;
  onOpenSettings: () => void;
  now: number;
}

/** Cada cuánto se releen proyectos y sesiones para ver qué está abierto. */
const REFRESH_MS = 10_000;

export function Projects(props: Props) {
  const { project, sessionId, onProject, onSession } = props;
  return (
    <div className="projects-view">
      {project && (
        <nav className="breadcrumb small" aria-label="Ruta">
          <button type="button" className="link-button" onClick={() => onProject(null)}>
            Proyectos
          </button>
          <ChevronRight size={12} strokeWidth={2} aria-hidden />
          <button
            type="button"
            className="link-button"
            aria-current={sessionId ? undefined : 'page'}
            onClick={() => onSession(null)}
          >
            {projectName(project)}
          </button>
          {sessionId && (
            <>
              <ChevronRight size={12} strokeWidth={2} aria-hidden />
              <span aria-current="page">Conversación</span>
            </>
          )}
        </nav>
      )}
      {project && sessionId ? (
        <Conversation
          key={sessionId}
          history={props.history}
          control={props.control}
          sessionId={sessionId}
          managed={props.controlState.sessions.find((s) => s.id === sessionId)}
          permissions={props.controlState.permissions.filter((p) => p.sessionId === sessionId)}
          tick={props.conversationTicks[sessionId] ?? 0}
          onOpenSession={onSession}
          now={props.now}
        />
      ) : project ? (
        <SessionList key={project} {...props} project={project} />
      ) : (
        <ProjectList {...props} />
      )}
    </div>
  );
}

function ProjectList({ history, onProject, onOpenSettings, now, demo }: Props) {
  const dashboard = useArt(demo);
  const load = useCallback(
    () => Promise.all([history.projects(), history.preferences()]),
    [history],
  );
  const { data, error, refresh } = usePolling(load, REFRESH_MS);
  const [filter, setFilter] = useState('');
  const [known, preferences] = data ?? [[], null];
  const projects = [...known];
  for (const { project: path } of [
    ...(dashboard.data?.plans ?? []),
    ...(dashboard.data?.images ?? []),
  ]) {
    if (!projects.some((p) => p.path === path))
      projects.push({
        path,
        name: projectName(path),
        sessions: 0,
        open: 0,
        lastActivity: null,
        inRoot: false,
        exists: true,
        git: false,
      });
  }
  const needle = filter.trim().toLowerCase();
  const shown = needle ? projects.filter((p) => p.path.toLowerCase().includes(needle)) : projects;
  return (
    <section className="panel">
      <header className="panel-head">
        <FolderOpen {...ICON} className="panel-icon" aria-hidden />
        <h2>Proyectos</h2>
        <span className="muted">{projects.length}</span>
        <span className="spacer" />
        <label className="search">
          <Search size={14} strokeWidth={1.75} aria-hidden />
          <input
            value={filter}
            placeholder="Buscar"
            aria-label="Buscar proyectos"
            onChange={(e) => setFilter(e.target.value)}
          />
        </label>
        <button
          type="button"
          className="icon-button"
          title="Actualizar"
          aria-label="Actualizar la lista de proyectos"
          onClick={() => void refresh()}
        >
          <RefreshCw {...ICON} aria-hidden />
        </button>
      </header>
      {preferences && (
        <p className="muted small">
          Proyectos con entregas, fases o tareas, sesiones de Claude Code y subcarpetas de{' '}
          <span className="mono">{preferences.projectsRoot}</span>.{' '}
          <button type="button" className="link-button" onClick={onOpenSettings}>
            Cambiar carpeta
          </button>
        </p>
      )}
      {error && <p className="danger small">{error}</p>}
      {!data && !error && <p className="muted">Cargando proyectos…</p>}
      {data && shown.length === 0 && <p className="muted">No hay proyectos que coincidan.</p>}
      {shown.length > 0 && (
        <table className="table">
          <thead>
            <tr>
              <th>Proyecto</th>
              <th className="num">Sesiones</th>
              <th>Estado</th>
              <th>Última actividad</th>
              {!demo && <th>Progreso visual</th>}
            </tr>
          </thead>
          <tbody>
            {shown.map((p) => (
              <ProjectRow
                key={p.path}
                project={p}
                onOpen={onProject}
                now={now}
                dashboard={demo ? null : dashboard}
              />
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function ProjectRow({
  dashboard,
  project: p,
  onOpen,
  now,
}: {
  dashboard: ReturnType<typeof useArt> | null;
  project: HistoryProject;
  onOpen: (path: string) => void;
  now: number;
}) {
  const Icon = p.git ? FolderGit2 : FolderOpen;
  const [expanded, toggle] = useState(false);
  const image = dashboard?.data?.images.find((i) => i.project === p.path);
  const plan = dashboard?.data?.plans.find((i) => i.project === p.path && i.id === image?.plan);
  return (
    <>
      <tr>
        <td>
          <button type="button" className="link-button row-title" onClick={() => onOpen(p.path)}>
            <Icon size={14} strokeWidth={1.75} aria-hidden /> {p.name}
          </button>
          <div className="muted mono small">{p.path}</div>
        </td>
        <td className="num">{p.sessions > 0 ? p.sessions : <span className="muted">—</span>}</td>
        <td>
          {p.open > 0 ? (
            <span className="pill pill-ok">
              <span className="dot" /> {p.open} abierta{p.open > 1 ? 's' : ''}
            </span>
          ) : !p.exists ? (
            <span className="pill pill-neutral">Carpeta no encontrada</span>
          ) : null}
        </td>
        <td className="muted">{p.lastActivity ? timeAgo(p.lastActivity, now) : '—'}</td>
        {dashboard && (
          <td>
            <button
              className="button button-sm"
              aria-expanded={expanded}
              onClick={() => toggle(!expanded)}
            >
              {expanded
                ? 'Ocultar'
                : image?.enabled
                  ? image.generating
                    ? 'Generando…'
                    : image.error
                      ? 'Revisar'
                      : plan
                        ? plan.parts.filter((i) => i.done).length +
                          ' / ' +
                          plan.parts.length +
                          ' hitos'
                        : 'Ver imagen'
                  : 'Activar imagen'}
            </button>
          </td>
        )}
      </tr>
      {dashboard && expanded && (
        <tr>
          <td colSpan={5}>
            <ArtPanel dashboard={dashboard} project={p.path} />
          </td>
        </tr>
      )}
    </>
  );
}

function SessionList(props: Props & { project: string }) {
  const dashboard = useArt(props.demo);
  const { history, control, controlState, roles, project, onSession, now } = props;
  const load = useCallback(() => history.sessions(project), [history, project]);
  const { data, error, refresh } = usePolling(load, REFRESH_MS);
  const [creating, setCreating] = useState(false);
  const sessions = data ?? [];
  return (
    <section className="panel">
      <header className="panel-head">
        <Layers {...ICON} className="panel-icon" aria-hidden />
        <h2>Sesiones de {projectName(project)}</h2>
        <span className="muted">{sessions.length}</span>
        <span className="spacer" />
        {control.enabled && !creating && (
          <button type="button" className="button button-sm" onClick={() => setCreating(true)}>
            <Plus size={14} strokeWidth={1.75} aria-hidden /> Nueva sesión
          </button>
        )}
        <button
          type="button"
          className="icon-button"
          title="Actualizar"
          aria-label="Actualizar las sesiones"
          onClick={() => void refresh()}
        >
          <RefreshCw {...ICON} aria-hidden />
        </button>
      </header>
      <p className="muted mono small">{project}</p>
      {!props.demo && <ArtPanel dashboard={dashboard} project={project} />}
      {creating && (
        <NewSession
          control={control}
          project={project}
          roles={roles}
          onCancel={() => setCreating(false)}
          onStarted={(id) => onSession(id)}
        />
      )}
      {error && <p className="danger small">{error}</p>}
      {!data && !error && <p className="muted">Cargando sesiones…</p>}
      {data && sessions.length === 0 && (
        <p className="muted">
          Todavía no hay sesiones de Claude Code en esta carpeta. Abre una con <code>claude</code>{' '}
          en ella y aparecerá aquí.
        </p>
      )}
      {sessions.length > 0 && (
        <table className="table">
          <thead>
            <tr>
              <th>Sesión</th>
              <th>Estado</th>
              <th className="num">Mensajes</th>
              <th className="num">Tokens</th>
              <th className="num">Coste</th>
              <th>Última actividad</th>
            </tr>
          </thead>
          <tbody>
            {sessions.map((s) => (
              <SessionRow
                key={s.id}
                session={s}
                managed={controlState.sessions.find((m) => m.id === s.id)}
                waiting={controlState.permissions.some((p) => p.sessionId === s.id)}
                onOpen={onSession}
                now={now}
              />
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function SessionRow({
  session: s,
  managed,
  waiting,
  onOpen,
  now,
}: {
  session: HistorySession;
  managed: ControlState['sessions'][number] | undefined;
  waiting: boolean;
  onOpen: (id: string) => void;
  now: number;
}) {
  return (
    <tr>
      <td className="session-cell">
        <button type="button" className="link-button row-title" onClick={() => onOpen(s.id)}>
          {s.title}
        </button>
        <div className="muted small">
          <span className="mono">{s.id.slice(0, 8)}</span>
          {s.gitBranch && (
            <>
              {' · '}
              <GitBranch size={11} strokeWidth={1.75} aria-hidden /> {s.gitBranch}
            </>
          )}
          {s.model && ` · ${s.model}`}
        </div>
      </td>
      <td>
        {isLive(managed) ? (
          <ManagedPill session={managed} waiting={waiting} />
        ) : (
          <OpenPill open={s.open} />
        )}
      </td>
      <td className="num">{s.messages}</td>
      <td className="num">{formatTokens(s.tokensIn + s.tokensOut)}</td>
      <td className="num">{s.usd === null ? '—' : formatUsd(s.usd)}</td>
      <td className="muted">{timeAgo(s.lastActivity, now)}</td>
    </tr>
  );
}
