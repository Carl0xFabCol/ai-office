import { BookOpen, MonitorPlay, Radio, WifiOff } from 'lucide-react';
import { ICON } from '../nav.js';

export function EmptyState({ offline, onGuide }: { offline: boolean; onGuide: () => void }) {
  const Icon = offline ? WifiOff : Radio;
  return (
    <section className="panel empty">
      <span className={`empty-icon${offline ? ' danger' : ''}`} aria-hidden>
        <Icon size={22} strokeWidth={1.5} />
      </span>
      <h2>{offline ? 'El servicio no responde' : 'Todavía no hay sesiones'}</h2>
      {offline ? (
        <p className="muted">
          Arranca el servicio con <code>pnpm dev</code> en la carpeta del proyecto. La interfaz se
          reconecta sola.
        </p>
      ) : (
        <>
          <p className="muted">Conecta Claude Code una sola vez y abre una sesión nueva:</p>
          <pre>pnpm hooks:install</pre>
          <p className="muted">
            Las sesiones aparecerán aquí en cuanto Claude Code envíe el primer evento.
          </p>
        </>
      )}
      <div className="form-actions">
        <button type="button" className="button" onClick={onGuide}>
          <BookOpen {...ICON} aria-hidden /> Cómo se usa
        </button>
        <a className="button button-ghost" href="?demo">
          <MonitorPlay {...ICON} aria-hidden /> Ver demostración
        </a>
      </div>
    </section>
  );
}
