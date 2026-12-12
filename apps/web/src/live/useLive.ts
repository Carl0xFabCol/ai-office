import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  generateSampleEvents,
  samplePhases,
  type AgentEvent,
  type LiveMessage,
} from '@ai-office/shared';
import { demoActions, serverActions, type OfficeActions } from './actions.js';
import { advanceAll, demoRoles, evaluateAll } from './pipeline.js';
import {
  applyEvents,
  emptyState,
  fromSnapshot,
  touchConversation,
  type LiveState,
} from './state.js';

export type Connection = 'connecting' | 'live' | 'offline' | 'demo';

export interface Live {
  state: LiveState;
  connection: Connection;
  actions: OfficeActions;
  /** Intenta conectar ya, sin esperar al siguiente reintento. */
  reconnect: () => void;
}

const DEMO_STEP_MS = 1500;
export const DEMO_PROJECT = '/proyectos/dex-staking';
const MAX_BACKOFF_MS = 15_000;

function liveUrl(): string {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${location.host}/api/live`;
}

/** Eventos de ejemplo con marcas de tiempo actuales e ids únicos por vuelta. */
export function demoRound(round: number, start: Date): AgentEvent[] {
  return generateSampleEvents({
    start,
    stepMs: DEMO_STEP_MS,
    session: `demo-${round}`,
    project: DEMO_PROJECT,
  }).map((event) => ({ ...event, id: `demo_${round}_${event.id}` }));
}

/** Estado inicial de la demostración: roles por defecto y el pipeline de ejemplo. */
export function demoState(start: Date): LiveState {
  return {
    ...emptyState,
    roles: demoRoles(start),
    phases: evaluateAll(samplePhases({ start, project: DEMO_PROJECT }), []),
  };
}

/** Aplica un evento de la demostración y reevalúa el pipeline como haría el servicio. */
export function applyDemoEvent(state: LiveState, event: AgentEvent): LiveState {
  const next = applyEvents(state, [event]);
  return { ...next, phases: advanceAll(next.phases, next.events, event.ts) };
}

/** Reproduce el guion de ejemplo en bucle, un evento cada `DEMO_STEP_MS`. */
function useDemo(enabled: boolean, setState: (fn: (s: LiveState) => LiveState) => void) {
  useEffect(() => {
    if (!enabled) return;
    let round = 0;
    let queue = demoRound(round, new Date());
    setState(() => demoState(new Date()));
    const timer = setInterval(() => {
      const event = queue.shift();
      if (event) {
        setState((s) => applyDemoEvent(s, { ...event, ts: new Date().toISOString() }));
      }
      if (queue.length === 0) {
        round += 1;
        queue = demoRound(round, new Date());
        // Cada vuelta empieza la fase de Implementación de nuevo.
        const start = new Date(Date.now() + DEMO_STEP_MS / 2);
        setState((s) => ({
          ...s,
          phases: evaluateAll(samplePhases({ start, project: DEMO_PROJECT }), s.events),
        }));
      }
    }, DEMO_STEP_MS);
    return () => clearInterval(timer);
  }, [enabled, setState]);
}

/** Conecta con `/api/live` y mantiene el estado; reconecta con espera creciente. */
export function useLive(demo: boolean): Live {
  const [state, setState] = useState<LiveState>(emptyState);
  const [connection, setConnection] = useState<Connection>(demo ? 'demo' : 'connecting');
  const reconnectRef = useRef<() => void>(() => undefined);

  useDemo(demo, setState);

  useEffect(() => {
    if (demo) return;
    let socket: WebSocket | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let attempts = 0;
    let closed = false;

    const connect = () => {
      retry = null;
      // Mientras se reintenta se sigue mostrando «Sin conexión», sin parpadear.
      if (attempts === 0) setConnection('connecting');
      socket = new WebSocket(liveUrl());
      socket.onmessage = (message: MessageEvent<string>) => {
        const data = JSON.parse(message.data) as LiveMessage;
        if (data.type === 'snapshot') {
          attempts = 0;
          setConnection('live');
          setState(fromSnapshot(data.snapshot));
        } else if (data.type === 'events') {
          setState((s) => applyEvents(s, data.events));
        } else if (data.type === 'roles') {
          setState((s) => ({ ...s, roles: data.roles }));
        } else if (data.type === 'phases') {
          setState((s) => ({ ...s, phases: data.phases }));
        } else if (data.type === 'control') {
          setState((s) => ({ ...s, control: data.control }));
        } else if (data.type === 'budget') {
          setState((s) => ({ ...s, budget: data.budget }));
        } else {
          setState((s) => touchConversation(s, data.session));
        }
      };
      socket.onclose = () => {
        if (closed) return;
        setConnection('offline');
        const wait = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** attempts);
        attempts += 1;
        retry = setTimeout(connect, wait);
      };
    };
    connect();
    reconnectRef.current = () => {
      // Solo si está esperando el siguiente reintento; si ya hay un intento en curso, se deja.
      if (closed || retry === null) return;
      clearTimeout(retry);
      connect();
    };

    return () => {
      closed = true;
      reconnectRef.current = () => undefined;
      if (retry) clearTimeout(retry);
      socket?.close();
    };
  }, [demo]);

  const actions = useMemo(() => (demo ? demoActions(setState) : serverActions), [demo]);
  const reconnect = useCallback(() => reconnectRef.current(), []);

  return { state, connection, actions, reconnect };
}
