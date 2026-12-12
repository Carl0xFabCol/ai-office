import { RefreshCw, WifiOff } from 'lucide-react';
import { ICON } from '../nav.js';

/**
 * Aviso fijo mientras el servicio local no responde: sin él, las vistas que piden datos
 * (Proyectos, Ajustes, lanzar sesiones) fallarían sin explicar por qué.
 */
export function OfflineBanner({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="banner-offline" role="alert">
      <WifiOff {...ICON} size={16} aria-hidden />
      <div>
        <strong>El servicio de AI Office no responde.</strong>{' '}
        <span className="muted">
          Comprueba que <code>pnpm dev</code> sigue abierto y busca errores con el prefijo{' '}
          <code>apps/server</code> en la terminal. Mientras tanto no se pueden ver proyectos ni
          lanzar sesiones; la interfaz se reconecta sola en cuanto vuelva.
        </span>
      </div>
      <span className="spacer" />
      <button type="button" className="button" onClick={onRetry}>
        <RefreshCw {...ICON} aria-hidden /> Reintentar ahora
      </button>
    </div>
  );
}
