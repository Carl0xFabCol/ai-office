import { useState } from 'react';
import { Check, ListChecks } from 'lucide-react';
import { phaseAt, type PhaseView, type TaskSummary } from '@ai-office/shared';
import { clockTime, projectName, timeAgo } from '../live/format.js';
import { ICON } from '../nav.js';

interface Props {
  tasks: TaskSummary[];
  phases: PhaseView[];
  project: string | null;
  now: number;
}

type Filter = 'all' | 'open' | 'done';

/** Tareas creadas con TaskCreate, con su agente, rol y la fase en la que se crearon. */
export function Tasks({ tasks, phases, project, now }: Props) {
  const [filter, setFilter] = useState<Filter>('all');
  const [onlyProject, setOnlyProject] = useState(true);
  const shown = tasks
    .filter((t) => !onlyProject || !project || t.project === project)
    .filter((t) => filter === 'all' || t.status === filter)
    .sort((a, b) => {
      if (a.status !== b.status) return a.status === 'open' ? -1 : 1;
      return a.createdAt < b.createdAt ? 1 : -1;
    });
  const open = shown.filter((t) => t.status === 'open').length;

  return (
    <section className="panel">
      <header className="panel-head">
        <ListChecks {...ICON} className="panel-icon" aria-hidden />
        <h2>Tareas</h2>
        <span className="muted">
          {open} abiertas · {shown.length - open} completadas
        </span>
        <span className="spacer" />
        {project && (
          <label className="check small">
            <input
              type="checkbox"
              checked={onlyProject}
              onChange={(e) => setOnlyProject(e.target.checked)}
            />
            Solo {projectName(project)}
          </label>
        )}
        <div className="segmented" role="radiogroup" aria-label="Estado">
          {(
            [
              ['all', 'Todas'],
              ['open', 'Abiertas'],
              ['done', 'Completadas'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={filter === id}
              className={filter === id ? 'on' : ''}
              onClick={() => setFilter(id)}
            >
              {label}
            </button>
          ))}
        </div>
      </header>
      {shown.length === 0 ? (
        <p className="muted">
          Todavía no hay tareas. Aparecen cuando un agente usa TaskCreate y se completan con
          TaskCompleted.
        </p>
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th>Tarea</th>
              <th>Estado</th>
              <th>Agente</th>
              <th>Rol</th>
              <th>Fase</th>
              <th>Creada</th>
              <th>Completada</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((task) => {
              const phase = phaseAt(phases, task.project, task.createdAt);
              return (
                <tr key={`${task.id}@${task.createdAt}`}>
                  <td>
                    {task.subject}
                    {!onlyProject && <div className="muted small">{projectName(task.project)}</div>}
                  </td>
                  <td>
                    {task.status === 'done' ? (
                      <span className="pill pill-ok">
                        <Check size={12} strokeWidth={2.5} aria-hidden /> Completada
                      </span>
                    ) : (
                      <span className="pill pill-neutral">Abierta</span>
                    )}
                  </td>
                  <td>
                    {task.agentId === null ? 'Agente principal' : (task.agentType ?? 'Subagente')}
                    <div className="muted mono small">{task.session.slice(0, 8)}</div>
                  </td>
                  <td>{task.role ?? <span className="muted">—</span>}</td>
                  <td>{phase?.name ?? <span className="muted">—</span>}</td>
                  <td className="muted">{timeAgo(task.createdAt, now)}</td>
                  <td className="muted">{task.completedAt ? clockTime(task.completedAt) : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}
