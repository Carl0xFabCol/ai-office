import { ArrowRight, Check, TriangleExclamationPoint, Workflow } from 'lucide-react';
import type { PhaseView } from '@ai-office/shared';
import { ICON } from '../nav.js';

interface Props {
  phases: PhaseView[];
  onOpen: () => void;
  onApprove: (id: string) => void;
}

export const PHASE_STATUS_LABEL = {
  done: 'Cumplida',
  active: 'En curso',
  pending: 'Pendiente',
} as const;

/** Fases del proyecto en una fila, como en el prototipo de Orquestación. */
export function PipelineStrip({ phases, onOpen, onApprove }: Props) {
  const waiting = phases.find((p) => p.awaitingApproval);
  return (
    <section className="panel pipeline-strip" aria-label="Pipeline del proyecto">
      <header className="panel-head">
        <Workflow {...ICON} className="panel-icon" aria-hidden />
        <h2>Pipeline</h2>
        <span className="spacer" />
        <button type="button" className="button button-ghost button-sm" onClick={onOpen}>
          Ver fases <ArrowRight {...ICON} size={14} aria-hidden />
        </button>
      </header>
      <ol className="strip">
        {phases.map((phase) => {
          const met = phase.progress.filter((p) => p.met).length;
          const state = phase.awaitingApproval ? 'waiting' : phase.status;
          return (
            <li key={phase.id} className={`strip-phase ${state}`}>
              <span className="strip-name">
                {phase.status === 'done' && <Check size={14} strokeWidth={2} aria-hidden />}
                {phase.name}
              </span>
              <span className="strip-meta">
                {phase.awaitingApproval
                  ? 'Espera aprobación'
                  : phase.status === 'active'
                    ? `${PHASE_STATUS_LABEL.active} · ${met}/${phase.progress.length}`
                    : PHASE_STATUS_LABEL[phase.status]}
              </span>
            </li>
          );
        })}
      </ol>
      {waiting && (
        <div className="banner-warn" role="status">
          <TriangleExclamationPoint {...ICON} aria-hidden /> La fase {waiting.name} cumple sus
          condiciones y espera tu aprobación.
          <span className="spacer" />
          <button
            type="button"
            className="button button-warn"
            onClick={() => onApprove(waiting.id)}
          >
            <Check {...ICON} aria-hidden /> Aprobar fase
          </button>
        </div>
      )}
    </section>
  );
}
