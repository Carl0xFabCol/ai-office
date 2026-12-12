import { useState } from 'react';
import { Play } from 'lucide-react';
import {
  PERMISSION_MODE_LABEL,
  PERMISSION_MODES,
  type ControlPermissionMode,
  type Role,
} from '@ai-office/shared';
import type { ControlClient } from '../live/control.js';

interface Props {
  control: ControlClient;
  project: string;
  roles: Role[];
  onCancel: () => void;
  onStarted: (sessionId: string) => void;
}

/** Modelos que se ofrecen; vacío usa el que tengas configurado en Claude Code. */
const MODELS: { value: string; label: string }[] = [
  { value: '', label: 'El de tu configuración' },
  { value: 'opus', label: 'Opus' },
  { value: 'sonnet', label: 'Sonnet' },
  { value: 'haiku', label: 'Haiku' },
];

/** Lanza Claude Code en el proyecto con el primer mensaje, un rol y un modo de permisos. */
export function NewSession({ control, project, roles, onCancel, onStarted }: Props) {
  const [prompt, setPrompt] = useState('');
  const [role, setRole] = useState('');
  const [model, setModel] = useState('');
  const [mode, setMode] = useState<ControlPermissionMode>('default');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const session = await control.start({
        project,
        prompt: prompt.trim(),
        role: role || null,
        model: model || null,
        permissionMode: mode,
      });
      onStarted(session.id);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <form
      className="new-session"
      onSubmit={(e) => {
        e.preventDefault();
        void start();
      }}
    >
      <label className="new-session-prompt">
        <span className="muted small">Primer mensaje</span>
        <textarea
          rows={4}
          value={prompt}
          autoFocus
          placeholder="¿Qué quieres que haga Claude en este proyecto?"
          onChange={(e) => setPrompt(e.target.value)}
        />
      </label>
      <div className="new-session-options">
        <label>
          <span className="muted small">Rol</span>
          <select value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="">Sin rol</option>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="muted small">Modelo</span>
          <select value={model} onChange={(e) => setModel(e.target.value)}>
            {MODELS.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="muted small">Permisos</span>
          <select value={mode} onChange={(e) => setMode(e.target.value as ControlPermissionMode)}>
            {PERMISSION_MODES.map((m) => (
              <option key={m} value={m}>
                {PERMISSION_MODE_LABEL[m]}
              </option>
            ))}
          </select>
        </label>
      </div>
      {role && (
        <p className="muted small">
          El rol tiene que estar escrito en <code>.claude/agents/{role}.md</code> del proyecto
          (Roles, «Escribir archivos»).
        </p>
      )}
      {error && <p className="danger small">{error}</p>}
      <div className="form-actions">
        <button type="button" className="button button-ghost" disabled={busy} onClick={onCancel}>
          Cancelar
        </button>
        <button type="submit" className="button button-primary" disabled={busy || !prompt.trim()}>
          <Play size={14} strokeWidth={1.75} aria-hidden />
          {busy ? 'Arrancando Claude Code…' : 'Empezar'}
        </button>
      </div>
    </form>
  );
}
