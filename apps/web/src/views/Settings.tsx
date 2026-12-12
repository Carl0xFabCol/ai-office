import { useEffect, useState } from 'react';
import { FolderOpen, MonitorPlay, Moon, Palette, Plug, Sun } from 'lucide-react';
import type { Theme } from '../App.js';
import type { HistoryClient } from '../live/history.js';
import { ICON } from '../nav.js';

interface Props {
  theme: Theme;
  onTheme: (theme: Theme) => void;
  demo: boolean;
  history: HistoryClient;
}

export function Settings({ theme, onTheme, demo, history }: Props) {
  return (
    <div className="settings">
      <ProjectsRoot history={history} />
      <section className="panel">
        <header className="panel-head">
          <Palette {...ICON} className="panel-icon" aria-hidden />
          <h2>Apariencia</h2>
        </header>
        <div className="segmented" role="radiogroup" aria-label="Tema">
          {(['dark', 'light'] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="radio"
              aria-checked={theme === t}
              className={theme === t ? 'on' : ''}
              onClick={() => onTheme(t)}
            >
              {t === 'dark' ? <Moon {...ICON} aria-hidden /> : <Sun {...ICON} aria-hidden />}
              {t === 'dark' ? 'Oscuro' : 'Claro'}
            </button>
          ))}
        </div>
      </section>
      <section className="panel">
        <header className="panel-head">
          <Plug {...ICON} className="panel-icon" aria-hidden />
          <h2>Conexión con Claude Code</h2>
        </header>
        <p>Instala los hooks y la telemetría en tu configuración de usuario de Claude Code:</p>
        <pre>pnpm hooks:install</pre>
        <p className="muted">
          Para quitarlos: <code>pnpm hooks:uninstall</code>. Se guarda una copia de seguridad del
          archivo antes de cada cambio.
        </p>
      </section>
      <section className="panel">
        <header className="panel-head">
          <MonitorPlay {...ICON} className="panel-icon" aria-hidden />
          <h2>Demostración</h2>
        </header>
        <p className="muted">Datos de ejemplo que no necesitan el servicio.</p>
        <a className="button" href={demo ? '?' : '?demo'}>
          {demo ? 'Salir de la demostración' : 'Ver la demostración'}
        </a>
      </section>
    </div>
  );
}

/** Carpeta cuyas subcarpetas aparecen en Proyectos. */
function ProjectsRoot({ history }: { history: HistoryClient }) {
  const [saved, setSaved] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    history.preferences().then(
      (p) => {
        setSaved(p.projectsRoot);
        setDraft(p.projectsRoot);
      },
      (e: Error) => setMessage({ ok: false, text: e.message }),
    );
  }, [history]);

  const save = async () => {
    try {
      const p = await history.setPreferences({ projectsRoot: draft.trim() });
      setSaved(p.projectsRoot);
      setDraft(p.projectsRoot);
      setMessage({ ok: true, text: 'Guardada' });
    } catch (e) {
      setMessage({ ok: false, text: (e as Error).message });
    }
  };

  return (
    <section className="panel">
      <header className="panel-head">
        <FolderOpen {...ICON} className="panel-icon" aria-hidden />
        <h2>Carpeta de proyectos</h2>
      </header>
      <p className="muted">
        Sus subcarpetas aparecen en Proyectos junto a las carpetas donde ya has usado Claude Code.
      </p>
      <form
        className="inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <input
          className="mono"
          value={draft}
          aria-label="Ruta de la carpeta de proyectos"
          placeholder="C:\\Users\\tu-usuario\\Documents"
          disabled={!history.canEdit}
          onChange={(e) => {
            setDraft(e.target.value);
            setMessage(null);
          }}
        />
        <button
          type="submit"
          className="button"
          disabled={!history.canEdit || !draft.trim() || draft.trim() === saved}
        >
          Guardar
        </button>
      </form>
      {message && <p className={`small ${message.ok ? 'ok' : 'danger'}`}>{message.text}</p>}
      {!history.canEdit && <p className="muted small">En la demostración no se puede cambiar.</p>}
    </section>
  );
}
