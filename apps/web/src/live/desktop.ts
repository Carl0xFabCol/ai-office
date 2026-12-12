/**
 * Puente con la app de escritorio (Tauri). En el navegador no existe y cada función
 * devuelve un valor neutro. Tauri expone `window.__TAURI__` (opción `withGlobalTauri`).
 */

type Invoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>;

interface TauriGlobal {
  core?: { invoke?: Invoke };
}

function invoke(): Invoke | null {
  const tauri = (globalThis as { __TAURI__?: TauriGlobal }).__TAURI__;
  return tauri?.core?.invoke ?? null;
}

export function isDesktop(): boolean {
  return invoke() !== null;
}

/** Notificación del sistema. Sin escritorio no hace nada (el aviso ámbar ya está en el panel). */
export async function notify(title: string, body: string): Promise<boolean> {
  const call = invoke();
  if (!call) return false;
  try {
    await call('plugin:notification|notify', { options: { title, body } });
    return true;
  } catch {
    return false;
  }
}

/** Arranque con el sistema: null si no se puede saber (navegador). */
export async function autostartEnabled(): Promise<boolean | null> {
  const call = invoke();
  if (!call) return null;
  try {
    return (await call('plugin:autostart|is_enabled')) === true;
  } catch {
    return null;
  }
}

export async function setAutostart(enabled: boolean): Promise<void> {
  const call = invoke();
  if (!call) throw new Error('Solo disponible en la app de escritorio');
  await call(enabled ? 'plugin:autostart|enable' : 'plugin:autostart|disable');
}
