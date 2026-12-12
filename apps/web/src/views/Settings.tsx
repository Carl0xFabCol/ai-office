import { MonitorPlay, Moon, Palette, Plug, Sun } from 'lucide-react';
import type { Theme } from '../App.js';
import { ICON } from '../nav.js';

interface Props {
  theme: Theme;
  onTheme: (theme: Theme) => void;
  demo: boolean;
}

export function Settings({ theme, onTheme, demo }: Props) {
  return (
    <div className="settings">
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
