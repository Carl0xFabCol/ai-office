import { useEffect, useState } from 'react';
import { generateSampleEvents, type AgentEvent, type LiveMessage } from '@ai-office/shared';
import { applyEvents, emptyState, fromSnapshot, type LiveState } from './state.js';

export type Connection = 'connecting' | 'live' | 'offline' | 'demo';

export interface Live {
  state: LiveState;
  connection: Connection;
}

const DEMO_STEP_MS = 1500;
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
    project: '/proyectos/dex-staking',
  }).map((event) => ({ ...event, id: `demo_${round}_${event.id}` }));
}

/** Reproduce el guion de ejemplo en bucle, un evento cada `DEMO_STEP_MS`. */
function useDemo(enabled: boolean, setState: (fn: (s: LiveState) => LiveState) => void) {
  useEffect(() => {
    if (!enabled) return;
    let round = 0;
    let queue = demoRound(round, new Date());
    const timer = setInterval(() => {
      const event = queue.shift();
      if (event) {
        setState((s) => applyEvents(s, [{ ...event, ts: new Date().toISOString() }]));
      }
      if (queue.length === 0) {
        round += 1;
        queue = demoRound(round, new Date());
      }
    }, DEMO_STEP_MS);
    return () => clearInterval(timer);
  }, [enabled, setState]);
}

/** Conecta con `/api/live` y mantiene el estado; reconecta con espera creciente. */
export function useLive(demo: boolean): Live {
  const [state, setState] = useState<LiveState>(emptyState);
  const [connection, setConnection] = useState<Connection>(demo ? 'demo' : 'connecting');

  useDemo(demo, setState);

  useEffect(() => {
    if (demo) return;
    let socket: WebSocket | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let attempts = 0;
    let closed = false;

    const connect = () => {
      setConnection('connecting');
      socket = new WebSocket(liveUrl());
      socket.onmessage = (message: MessageEvent<string>) => {
        const data = JSON.parse(message.data) as LiveMessage;
        if (data.type === 'snapshot') {
          attempts = 0;
          setConnection('live');
          setState(fromSnapshot(data.snapshot));
        } else {
          setState((s) => applyEvents(s, data.events));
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

    return () => {
      closed = true;
      if (retry) clearTimeout(retry);
      socket?.close();
    };
  }, [demo]);

  return { state, connection };
}
