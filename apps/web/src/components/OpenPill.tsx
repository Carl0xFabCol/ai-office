import type { OpenSessionStatus } from '@ai-office/shared';

/** Estado de una sesión abierta en otra ventana: verde si está trabajando. */
export function OpenPill({ open }: { open: OpenSessionStatus | null }) {
  if (open === 'busy') {
    return (
      <span className="pill pill-ok">
        <span className="dot" /> Trabajando
      </span>
    );
  }
  if (open === 'idle') return <span className="pill pill-neutral">Abierta</span>;
  return null;
}
