import { useState } from 'react';
import {
  Check,
  Circle,
  CircleCheck,
  Flag,
  Hourglass,
  Pencil,
  Plus,
  Trash,
  Workflow,
} from 'lucide-react';
import {
  CONDITION_LABELS,
  CONDITION_TYPES,
  type ConditionType,
  type PhaseInput,
  type PhaseView,
} from '@ai-office/shared';
import { ProjectPicker } from '../components/ProjectPicker.js';
import { PHASE_STATUS_LABEL } from '../components/PipelineStrip.js';
import type { OfficeActions } from '../live/actions.js';
import { clockTime } from '../live/format.js';
import { ICON } from '../nav.js';

interface Props {
  project: string | null;
  projects: string[];
  onProject: (project: string) => void;
  phases: PhaseView[];
  actions: OfficeActions;
}

const EMPTY: PhaseInput = { name: '', goal: '', conditions: [{ type: 'tasks-completed' }] };

function PhaseForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial: PhaseInput;
  submitLabel: string;
  /** Devuelve false si no se pudo guardar. */
  onSubmit: (input: PhaseInput) => Promise<boolean>;
  onCancel?: () => void;
}) {
  const [input, setInput] = useState(initial);
  const toggle = (type: ConditionType, on: boolean) =>
    setInput((i) => ({
      ...i,
      conditions: on
        ? CONDITION_TYPES.filter((t) => t === type || i.conditions.some((c) => c.type === t)).map(
            (t) => ({ type: t }),
          )
        : i.conditions.filter((c) => c.type !== type),
    }));
  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        void onSubmit(input).then((ok) => {
          if (ok) setInput(initial);
        });
      }}
    >
      <label>
        <span>Nombre</span>
        <input
          required
          maxLength={60}
          value={input.name}
          onChange={(e) => setInput({ ...input, name: e.target.value })}
        />
      </label>
      <label>
        <span>Objetivo</span>
        <textarea
          rows={2}
          maxLength={500}
          value={input.goal}
          onChange={(e) => setInput({ ...input, goal: e.target.value })}
        />
      </label>
      <fieldset>
        <legend>Condiciones de salida</legend>
        {CONDITION_TYPES.map((type) => (
          <label key={type} className="check">
            <input
              type="checkbox"
              checked={input.conditions.some((c) => c.type === type)}
              onChange={(e) => toggle(type, e.target.checked)}
            />
            {CONDITION_LABELS[type]}
          </label>
        ))}
      </fieldset>
      <div className="form-actions">
        <button type="submit" className="button button-primary">
          {submitLabel}
        </button>
        {onCancel && (
          <button type="button" className="link-button muted" onClick={onCancel}>
            Cancelar
          </button>
        )}
      </div>
    </form>
  );
}

function statusPill(phase: PhaseView) {
  if (phase.awaitingApproval) {
    return (
      <span className="pill pill-warn">
        <Hourglass size={12} strokeWidth={2} aria-hidden /> Espera aprobación
      </span>
    );
  }
  if (phase.status === 'done') {
    return (
      <span className="pill pill-ok">
        <Check size={12} strokeWidth={2.5} aria-hidden /> Cumplida
      </span>
    );
  }
  if (phase.status === 'active') {
    return (
      <span className="pill pill-neutral">
        <span className="dot ok" /> En curso
      </span>
    );
  }
  return <span className="muted small">{PHASE_STATUS_LABEL.pending}</span>;
}

export function Pipeline({ project, projects, onProject, phases, actions }: Props) {
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = (fn: () => Promise<void>): Promise<boolean> =>
    fn().then(
      () => {
        setError(null);
        return true;
      },
      (e: Error) => {
        setError(e.message);
        return false;
      },
    );

  return (
    <div className="pipeline-view">
      <section className="panel">
        <header className="panel-head">
          <Workflow {...ICON} className="panel-icon" aria-hidden />
          <h2>Fases del proyecto</h2>
          <span className="muted">
            Fases con objetivo y condiciones de salida. La aprobación solo avisa: nunca bloquea a
            los agentes.
          </span>
        </header>
        <ProjectPicker project={project} projects={projects} onChange={onProject} />
        {error && (
          <p className="danger" role="alert">
            {error}
          </p>
        )}
      </section>

      {project && phases.length === 0 && (
        <section className="panel">
          <p>Este proyecto todavía no tiene pipeline.</p>
          <button
            type="button"
            className="button button-primary"
            onClick={() => run(() => actions.createDefaultPipeline(project))}
          >
            <Plus {...ICON} aria-hidden /> Crear pipeline por defecto
          </button>
          <p className="muted small">
            Descubrimiento, Arquitectura, Implementación, Auditoría y Despliegue. Puedes editarlas
            después.
          </p>
        </section>
      )}

      <ol className="phases">
        {phases.map((phase, index) => (
          <li
            key={phase.id}
            className={`panel phase ${phase.awaitingApproval ? 'waiting' : phase.status}`}
          >
            {editing === phase.id ? (
              <PhaseForm
                initial={{ name: phase.name, goal: phase.goal, conditions: phase.conditions }}
                submitLabel="Guardar"
                onSubmit={(input) =>
                  run(async () => {
                    await actions.updatePhase(phase.id, input);
                    setEditing(null);
                  })
                }
                onCancel={() => setEditing(null)}
              />
            ) : (
              <>
                <header className="panel-head">
                  <span className="phase-index">{index + 1}</span>
                  <h2>{phase.name}</h2>
                  {statusPill(phase)}
                  <span className="spacer" />
                  {phase.startedAt && (
                    <span className="muted small">
                      {phase.completedAt
                        ? `${clockTime(phase.startedAt)} – ${clockTime(phase.completedAt)}`
                        : `desde ${clockTime(phase.startedAt)}`}
                    </span>
                  )}
                </header>
                {phase.goal && <p className="phase-goal">{phase.goal}</p>}
                {phase.progress.length > 0 ? (
                  <ul className="conditions">
                    {phase.progress.map((c) => (
                      <li key={c.type} className={c.met ? 'met' : ''}>
                        {c.met ? (
                          <CircleCheck {...ICON} size={15} aria-hidden />
                        ) : (
                          <Circle {...ICON} size={15} aria-hidden />
                        )}
                        <span>{CONDITION_LABELS[c.type]}</span>
                        <span className="muted">
                          {phase.status === 'pending' ? 'Al empezar la fase' : c.detail}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted small">Sin condiciones: se cierra marcando la siguiente.</p>
                )}
                <div className="form-actions">
                  {phase.status === 'active' &&
                    phase.conditions.some((c) => c.type === 'approval') &&
                    phase.approvedAt === null && (
                      <button
                        type="button"
                        className={`button${phase.awaitingApproval ? ' button-warn' : ''}`}
                        onClick={() => run(() => actions.approvePhase(phase.id))}
                      >
                        <Check {...ICON} aria-hidden /> Aprobar
                      </button>
                    )}
                  {phase.status !== 'active' && (
                    <button
                      type="button"
                      className="button"
                      onClick={() => run(() => actions.activatePhase(phase.id))}
                    >
                      <Flag {...ICON} aria-hidden /> Marcar como actual
                    </button>
                  )}
                  <button type="button" className="button" onClick={() => setEditing(phase.id)}>
                    <Pencil {...ICON} aria-hidden /> Editar
                  </button>
                  <button
                    type="button"
                    className="button button-danger"
                    onClick={() => {
                      if (confirm(`¿Eliminar la fase ${phase.name}?`)) {
                        void run(() => actions.deletePhase(phase.id));
                      }
                    }}
                  >
                    <Trash {...ICON} aria-hidden /> Eliminar
                  </button>
                </div>
              </>
            )}
          </li>
        ))}
      </ol>

      {project && (
        <section className="panel">
          <header className="panel-head">
            <Plus {...ICON} className="panel-icon" aria-hidden />
            <h2>Nueva fase</h2>
          </header>
          <PhaseForm
            initial={EMPTY}
            submitLabel="Añadir fase"
            onSubmit={(input) => run(() => actions.createPhase(project, input))}
          />
        </section>
      )}
    </div>
  );
}
