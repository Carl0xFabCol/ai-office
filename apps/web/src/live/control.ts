import type { ManagedSession, SendMessageInput, StartSessionInput } from '@ai-office/shared';

/**
 * Lanzar sesiones de Claude Code, escribirles y responder a sus permisos. Las rutas exigen
 * el token local, que el panel pide al servicio una vez. El estado llega por el canal en vivo.
 */
export interface ControlClient {
  /** En la demostración no se ejecuta nada. */
  enabled: boolean;
  start(input: StartSessionInput): Promise<ManagedSession>;
  /** Escribe en una sesión: si está cerrada la reanuda; con `fork`, en una copia nueva. */
  send(id: string, input: SendMessageInput): Promise<ManagedSession | undefined>;
  interrupt(id: string): Promise<void>;
  stop(id: string): Promise<void>;
  decide(requestId: string, allow: boolean): Promise<void>;
}

let tokenPromise: Promise<string> | null = null;

/** Token local que exigen las rutas que actúan fuera de AI Office. */
export function token(): Promise<string> {
  tokenPromise ??= fetch('/api/control/token')
    .then((r) => r.json() as Promise<{ token: string }>)
    .then((d) => d.token)
    .catch((error: unknown) => {
      tokenPromise = null;
      throw error;
    });
  return tokenPromise;
}

async function call<T>(url: string, body: unknown = {}): Promise<T> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${await token()}` },
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(data.error ?? `Error ${response.status}`);
  return data;
}

const path = (id: string) => `/api/control/sessions/${encodeURIComponent(id)}`;

export const serverControl: ControlClient = {
  enabled: true,
  async start(input) {
    return (await call<{ session: ManagedSession }>('/api/control/sessions', input)).session;
  },
  async send(id, input) {
    return (await call<{ session?: ManagedSession }>(`${path(id)}/messages`, input)).session;
  },
  async interrupt(id) {
    await call(`${path(id)}/interrupt`);
  },
  async stop(id) {
    await call(`${path(id)}/stop`);
  },
  async decide(requestId, allow) {
    await call(`/api/control/permissions/${encodeURIComponent(requestId)}`, { allow });
  },
};

const unavailable = () =>
  Promise.reject(new Error('En la demostración no se lanzan sesiones de Claude Code'));

export const demoControl: ControlClient = {
  enabled: false,
  start: unavailable,
  send: unavailable,
  interrupt: unavailable,
  stop: unavailable,
  decide: unavailable,
};
