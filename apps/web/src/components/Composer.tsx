import { useState } from 'react';
import { CirclePause, CircleStop, GitFork, Send, ShieldQuestion } from 'lucide-react';
import {
  PERMISSION_MODE_LABEL,
  PERMISSION_MODES,
  type ControlPermissionMode,
  type ManagedSession,
  type PermissionRequest,
} from '@ai-office/shared';
import type { ControlClient } from '../live/control.js';

/** La sesión tiene su proceso abierto desde el panel. */
export function isLive(session: ManagedSession | undefined): session is ManagedSession {
  return session !== undefined && session.status !== 'stopped' && session.status !== 'error';
}

const STATUS: Record<ManagedSession['status'], { label: string; className: string }> = {
  starting: { label: 'Arrancando', className: 'pill pill-neutral' },
  working: { label: 'Trabajando', className: 'pill pill-ok' },
  idle: { label: 'Espera tu mensaje', className: 'pill pill-neutral' },
  stopped: { label: 'Detenida', className: 'pill pill-neutral' },
  error: { label: 'Error', className: 'pill pill-danger' },
};

export function ManagedPill({ session, waiting }: { session: ManagedSession; waiting: boolean }) {
  if (waiting) return <span className="pill pill-warn">Espera tu permiso</span>;
  const s = STATUS[session.status];
  return (
    <span className={s.className}>
      {session.status === 'working' && <span className="dot" />}
      {s.label}
    </span>
  );
}

interface ComposerProps {
  control: ControlClient;
  sessionId: string;
  managed: ManagedSession | undefined;
  /** Abierta en otra ventana: solo se puede escribir en una copia. */
  elsewhere: boolean;
  /** Tras enviar, con el id de la sesión que recibió el mensaje (otro si se bifurcó). */
  onSent: (sessionId: string) => void;
}

/** Cuadro para escribir a una sesión: le pasa el mensaje, la reanuda o crea una copia. */
export function Composer({ control, sessionId, managed, elsewhere, onSent }: ComposerProps) {
  const [text, setText] = useState('');
  const [mode, setMode] = useState<ControlPermissionMode>('default');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const live = isLive(managed);

  if (!control.enabled) {
    return (
      <p className="composer-note muted small">
        En la demostración no se puede escribir a las sesiones.
      </p>
    );
  }

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const send = () =>
    act(async () => {
      const value = text.trim();
      if (!value) return;
      const session = await control.send(sessionId, {
        text: value,
        fork: elsewhere,
        permissionMode: mode,
      });
      setText('');
      onSent(session?.id ?? sessionId);
    });

  const hint = live
    ? 'Escribe a Claude. Si está trabajando, lo leerá al terminar el paso actual.'
    : elsewhere
      ? 'Se enviará a una copia nueva de esta sesión; la original sigue en su ventana.'
      : 'Al enviar se reanuda la sesión en este proyecto.';

  return (
    <form
      className="composer"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <textarea
        value={text}
        rows={3}
        placeholder={hint}
        aria-label="Mensaje para Claude"
        disabled={busy}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          // Enter envía; Mayús+Enter añade una línea.
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void send();
          }
        }}
      />
      <div className="composer-actions">
        {!live && (
          <label className="small muted">
            Permisos{' '}
            <select value={mode} onChange={(e) => setMode(e.target.value as ControlPermissionMode)}>
              {PERMISSION_MODES.map((m) => (
                <option key={m} value={m}>
                  {PERMISSION_MODE_LABEL[m]}
                </option>
              ))}
            </select>
          </label>
        )}
        {error && <span className="danger small">{error}</span>}
        <span className="spacer" />
        {live && managed.status === 'working' && (
          <button
            type="button"
            className="button button-sm"
            disabled={busy}
            onClick={() => void act(() => control.interrupt(sessionId))}
          >
            <CirclePause size={14} strokeWidth={1.75} aria-hidden /> Interrumpir
          </button>
        )}
        {live && (
          <button
            type="button"
            className="button button-sm button-ghost"
            title="Cierra Claude Code. La sesión queda en el historial y se puede reanudar."
            disabled={busy}
            onClick={() => void act(() => control.stop(sessionId))}
          >
            <CircleStop size={14} strokeWidth={1.75} aria-hidden /> Detener
          </button>
        )}
        <button type="submit" className="button button-primary" disabled={busy || !text.trim()}>
          {elsewhere ? (
            <GitFork size={14} strokeWidth={1.75} aria-hidden />
          ) : (
            <Send size={14} strokeWidth={1.75} aria-hidden />
          )}
          {busy ? 'Enviando…' : elsewhere ? 'Enviar a una copia' : 'Enviar'}
        </button>
      </div>
    </form>
  );
}

/** Una herramienta que espera tu permiso, con su entrada y los botones para decidir. */
export function PermissionCard({
  request,
  control,
}: {
  request: PermissionRequest;
  control: ControlClient;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const decide = async (allow: boolean) => {
    setBusy(true);
    try {
      await control.decide(request.id, allow);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <div className="permission-card" role="alert">
      <div className="permission-head">
        <ShieldQuestion size={16} strokeWidth={1.75} aria-hidden />
        <strong>Claude quiere usar {request.tool}</strong>
        <span className="mono small permission-label">{request.label}</span>
      </div>
      {request.reason && <p className="small">{request.reason}</p>}
      <details>
        <summary className="small">Ver la entrada completa</summary>
        <pre>{request.input}</pre>
      </details>
      <div className="permission-actions">
        {error && <span className="danger small">{error}</span>}
        <span className="spacer" />
        <button
          type="button"
          className="button button-sm"
          disabled={busy}
          onClick={() => void decide(false)}
        >
          Denegar
        </button>
        <button
          type="button"
          className="button button-sm button-primary"
          disabled={busy}
          onClick={() => void decide(true)}
        >
          Permitir
        </button>
      </div>
    </div>
  );
}
