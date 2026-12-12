import { MAIN_AGENT_ID } from '@ai-office/shared';
import type { AgentView } from './state.js';

export interface Placed {
  agent: AgentView;
  depth: number;
  row: number;
}

/**
 * Coloca los agentes en columnas por profundidad (principal, subagentes,
 * sub-subagentes...). Dentro de cada columna, por orden de inicio.
 */
export function layoutAgents(agents: AgentView[]): Placed[] {
  const byId = new Map(agents.map((a) => [a.id, a]));
  const depthOf = (agent: AgentView): number => {
    let depth = 0;
    let current: AgentView | undefined = agent;
    const seen = new Set<string>();
    while (current && current.id !== MAIN_AGENT_ID && !seen.has(current.id)) {
      seen.add(current.id);
      depth += 1;
      current = byId.get(current.parentId ?? MAIN_AGENT_ID);
    }
    return depth;
  };
  const rows = new Map<number, number>();
  return [...agents]
    .sort((a, b) => (a.startedAt < b.startedAt ? -1 : a.startedAt > b.startedAt ? 1 : 0))
    .map((agent) => {
      const depth = depthOf(agent);
      const row = rows.get(depth) ?? 0;
      rows.set(depth, row + 1);
      return { agent, depth, row };
    });
}
