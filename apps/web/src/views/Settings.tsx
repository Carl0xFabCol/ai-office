import type { Theme } from '../App.js';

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
              {t === 'dark' ? 'Oscuro' : 'Claro'}
            </button>
          ))}
        </div>
      </section>
      <section className="panel">
        <header className="panel-head">
          <h2>Conexión con Claude Code</h2>
        </header>
        <p>Instala los hooks y la telemetría en tu configuración de usuario de Claude Code:</p>
        <pre>pnpm --filter @ai-office/server setup install</pre>
        <p className="muted">
          Para quitarlos: <code>setup uninstall</code>. Se guarda una copia de seguridad del archivo
          antes de cada cambio.
        </p>
      </section>
      <section className="panel">
        <header className="panel-head">
          <h2>Demostración</h2>
        </header>
        <p>
          {demo ? (
            <a href="?">Salir de la demostración</a>
          ) : (
            <a href="?demo">Ver una demostración con datos de ejemplo</a>
          )}
        </p>
      </section>
    </div>
  );
}
