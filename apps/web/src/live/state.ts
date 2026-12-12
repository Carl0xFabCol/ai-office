import {
  MAIN_AGENT_ID,
  type AgentEvent,
  type AgentSummary,
  type SessionSummary,
  type Snapshot,
} from '@ai-office/shared';

/**
 * Estado de la interfaz construido a partir de los eventos. Son funciones puras:
 * el estado inicial llega en el snapshot y cada evento nuevo se aplica encima.
 */

export interface StepView {
  id: string;
  ts: string;
  summary: string;
  status: AgentEvent['status'];
}

export interface AgentView extends AgentSummary {
  lastSummary: string | null;
  steps: number;
  errors: number;
  /** Últimos pasos, del más nuevo al más antiguo. */
  recent: StepView[];
}

export interface SessionView extends SessionSummary {
  pendingApproval: boolean;
}

export interface LiveState {
  sessions: Record<string, SessionView>;
  agents: Record<string, Record<string, AgentView>>;
  /** Eventos recientes, del más nuevo al más antiguo. */
  events: AgentEvent[];
}

export const MAX_EVENTS = 400;
const MAX_RECENT = 8;

export const emptyState: LiveState = { sessions: {}, agents: {}, events: [] };

const later = (a: string, b: string) => (a > b ? a : b);

function toAgentView(summary: AgentSummary): AgentView {
  return { ...summary, lastSummary: null, steps: 0, errors: 0, recent: [] };
}

function newAgent(event: AgentEvent, id: string): AgentView {
  return toAgentView({
    sessionId: event.session,
    id,
    parentId: id === MAIN_AGENT_ID ? null : (event.agent.parent ?? MAIN_AGENT_ID),
    type: event.agent.type,
    role: event.agent.role,
    status: 'active',
    startedAt: event.ts,
    endedAt: null,
    lastEventAt: event.ts,
    tokensIn: 0,
    tokensOut: 0,
    usd: 0,
  });
}

function newSession(event: AgentEvent): SessionView {
  return {
    id: event.session,
    project: event.project,
    provider: event.provider,
    model: event.model,
    startedAt: event.ts,
    endedAt: null,
    lastEventAt: event.ts,
    tokensIn: 0,
    tokensOut: 0,
    cacheRead: 0,
    usd: 0,
    pendingApproval: false,
  };
}

const CLEARS_APPROVAL = new Set<AgentEvent['kind']>([
  'tool.started',
  'tool.finished',
  'turn.started',
  'turn.ended',
  'session.ended',
]);

/**
 * Aplica un evento. Con `countUsage: false` no suma consumo: se usa al rehidratar
 * el snapshot, cuyos totales ya incluyen esos eventos.
 */
export function applyEvent(state: LiveState, event: AgentEvent, countUsage = true): LiveState {
  const usage = countUsage ? event.usage : null;

  const prevSession = state.sessions[event.session] ?? newSession(event);
  const session: SessionView = {
    ...prevSession,
    lastEventAt: later(prevSession.lastEventAt, event.ts),
    project: event.project !== 'desconocido' ? event.project : prevSession.project,
    tokensIn: prevSession.tokensIn + (usage?.in ?? 0),
    tokensOut: prevSession.tokensOut + (usage?.out ?? 0),
    cacheRead: prevSession.cacheRead + (usage?.cacheRead ?? 0),
    usd: prevSession.usd + (usage?.usd ?? 0),
  };
  if (event.kind === 'session.started') {
    session.endedAt = null;
    if (event.model) session.model = event.model;
  }
  if (event.kind === 'session.ended') session.endedAt = event.ts;
  if (event.kind === 'approval.requested') session.pendingApproval = true;
  else if (CLEARS_APPROVAL.has(event.kind)) session.pendingApproval = false;

  const agentId = event.agent.id ?? MAIN_AGENT_ID;
  let sessionAgents = { ...(state.agents[event.session] ?? {}) };
  const prevAgent = sessionAgents[agentId] ?? newAgent(event, agentId);
  const agent: AgentView = {
    ...prevAgent,
    lastEventAt: later(prevAgent.lastEventAt, event.ts),
    type: event.agent.type ?? prevAgent.type,
    role: event.agent.role ?? prevAgent.role,
    parentId: event.agent.parent ?? prevAgent.parentId,
    tokensIn: prevAgent.tokensIn + (usage?.in ?? 0),
    tokensOut: prevAgent.tokensOut + (usage?.out ?? 0),
    usd: prevAgent.usd + (usage?.usd ?? 0),
  };
  if (event.kind === 'agent.started') {
    agent.status = 'active';
    agent.endedAt = null;
  }
  if (event.kind === 'agent.ended') {
    agent.status = 'ended';
    agent.endedAt = event.ts;
  }
  if (event.kind !== 'usage') {
    agent.lastSummary = event.summary;
    agent.recent = [
      { id: event.id, ts: event.ts, summary: event.summary, status: event.status },
      ...prevAgent.recent,
    ].slice(0, MAX_RECENT);
  }
  if (event.kind === 'tool.finished') agent.steps = prevAgent.steps + 1;
  if (event.status === 'error') agent.errors = prevAgent.errors + 1;
  sessionAgents[agentId] = agent;

  if (event.kind === 'session.ended') {
    sessionAgents = Object.fromEntries(
      Object.entries(sessionAgents).map(([id, a]) => [
        id,
        a.status === 'ended' ? a : { ...a, status: 'ended' as const, endedAt: event.ts },
      ]),
    );
  }

  return {
    sessions: { ...state.sessions, [event.session]: session },
    agents: { ...state.agents, [event.session]: sessionAgents },
    events: state.events,
  };
}

/** Aplica un lote de eventos nuevos e ignora los que ya se habían recibido. */
export function applyEvents(state: LiveState, events: AgentEvent[]): LiveState {
  const seen = new Set(state.events.map((e) => e.id));
  let next = state;
  const fresh: AgentEvent[] = [];
  for (const event of events) {
    if (seen.has(event.id)) continue;
    seen.add(event.id);
    next = applyEvent(next, event);
    fresh.push(event);
  }
  if (fresh.length === 0) return state;
  const merged = [...fresh.reverse(), ...next.events].sort((a, b) => (a.ts < b.ts ? 1 : -1));
  return { ...next, events: merged.slice(0, MAX_EVENTS) };
}

export function fromSnapshot(snapshot: Snapshot): LiveState {
  let state: LiveState = {
    sessions: Object.fromEntries(
      snapshot.sessions.map((s) => [s.id, { ...s, pendingApproval: false }]),
    ),
    agents: {},
    events: snapshot.events.slice(0, MAX_EVENTS),
  };
  for (const a of snapshot.agents) {
    state.agents[a.sessionId] = { ...(state.agents[a.sessionId] ?? {}), [a.id]: toAgentView(a) };
  }
  // Los eventos recientes completan el último paso de cada agente sin volver a sumar consumo.
  for (const event of [...snapshot.events].reverse()) {
    state = applyEvent(state, event, false);
  }
  // Los totales y estados del servicio mandan sobre lo reconstruido.
  for (const s of snapshot.sessions) {
    const current = state.sessions[s.id];
    if (current) state.sessions[s.id] = { ...current, ...s };
  }
  for (const a of snapshot.agents) {
    const current = state.agents[a.sessionId]?.[a.id];
    if (current) state.agents[a.sessionId]![a.id] = { ...current, ...a };
  }
  return state;
}

/** La sesión más reciente, para mostrarla por defecto. */
export function latestSessionId(state: LiveState): string | null {
  let best: SessionView | null = null;
  for (const s of Object.values(state.sessions)) {
    if (!best || s.lastEventAt > best.lastEventAt) best = s;
  }
  return best?.id ?? null;
}
