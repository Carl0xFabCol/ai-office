import type { AgentEvent, AgentRef, EventKind, EventStatus, Usage } from './events.js';

/**
 * Generador de eventos de ejemplo para desarrollar la interfaz sin Claude Code.
 * Es determinista: la misma semilla produce siempre la misma secuencia.
 */

interface SampleStep {
  agent: AgentRef;
  kind: EventKind;
  summary: string;
  status?: EventStatus;
  usage?: Usage;
  durationMs?: number;
}

const MAIN: AgentRef = { id: null, parent: null, type: null, role: 'coordinador' };
const CONTRATOS: AgentRef = {
  id: 'a1c0ntr4',
  parent: null,
  type: 'dev-contratos',
  role: 'dev-contratos',
};
const TESTER: AgentRef = {
  id: 'a7e57e12',
  parent: 'a1c0ntr4',
  type: 'test-runner',
  role: 'dev-contratos',
};
const DAPP: AgentRef = { id: 'a9da9901', parent: null, type: 'dev-dapp', role: 'dev-dapp' };
const EXPLORE: AgentRef = { id: 'aexp1015', parent: 'a9da9901', type: 'Explore', role: 'dev-dapp' };

const usage = (inTok: number, outTok: number, cacheRead: number, usd: number): Usage => ({
  in: inTok,
  out: outTok,
  cacheRead,
  cacheWrite: 0,
  usd,
});

const SCRIPT: SampleStep[] = [
  { agent: MAIN, kind: 'session.started', summary: 'Sesión iniciada como Coordinador' },
  { agent: MAIN, kind: 'turn.started', summary: 'Prompt: revisar fase de Implementación' },
  { agent: MAIN, kind: 'task.created', summary: 'Tarea creada: Corregir claimRewards' },
  { agent: CONTRATOS, kind: 'agent.started', summary: 'Subagente dev-contratos iniciado' },
  { agent: CONTRATOS, kind: 'tool.started', summary: 'Read contracts/StakingPool.sol' },
  {
    agent: CONTRATOS,
    kind: 'tool.finished',
    summary: 'Read contracts/StakingPool.sol',
    durationMs: 40,
  },
  {
    agent: CONTRATOS,
    kind: 'usage',
    summary: 'Petición al modelo',
    usage: usage(4200, 610, 18000, 0.031),
  },
  {
    agent: CONTRATOS,
    kind: 'tool.finished',
    summary: 'Edit contracts/StakingPool.sol +38 −12',
    durationMs: 120,
  },
  { agent: TESTER, kind: 'agent.started', summary: 'Subagente test-runner iniciado' },
  {
    agent: TESTER,
    kind: 'tool.finished',
    summary: 'Bash: forge test, 42 pasan, 3 fallan',
    status: 'error',
    durationMs: 8400,
  },
  {
    agent: TESTER,
    kind: 'agent.ended',
    summary: 'test-runner terminado: 3 fallos en claimRewards',
  },
  { agent: DAPP, kind: 'agent.started', summary: 'Subagente dev-dapp iniciado' },
  { agent: EXPLORE, kind: 'agent.started', summary: 'Subagente Explore iniciado' },
  { agent: EXPLORE, kind: 'tool.finished', summary: 'Grep "stake(" en src/', durationMs: 65 },
  { agent: EXPLORE, kind: 'agent.ended', summary: 'Explore terminado' },
  {
    agent: DAPP,
    kind: 'tool.finished',
    summary: 'Edit src/hooks/useStake.ts +21 −4',
    durationMs: 90,
  },
  {
    agent: DAPP,
    kind: 'usage',
    summary: 'Petición al modelo',
    usage: usage(3100, 480, 12000, 0.022),
  },
  {
    agent: MAIN,
    kind: 'approval.requested',
    summary: 'DevOps pide aprobación: desplegar en testnet',
    status: 'pending',
  },
  { agent: MAIN, kind: 'task.completed', summary: 'Tarea completada: Eventos de recompensa' },
  { agent: MAIN, kind: 'turn.ended', summary: 'Turno terminado' },
];

export interface SampleOptions {
  /** Número de eventos a generar. Por defecto, la secuencia completa una vez. */
  count?: number;
  /** Instante del primer evento. */
  start?: Date;
  /** Separación entre eventos en milisegundos. */
  stepMs?: number;
  session?: string;
  project?: string;
  workspace?: string;
}

export function generateSampleEvents(options: SampleOptions = {}): AgentEvent[] {
  const {
    count = SCRIPT.length,
    start = new Date('2026-12-12T14:00:00.000Z'),
    stepMs = 2500,
    session = 'sample-session',
    project = '/proyectos/dex-staking',
    workspace = 'local',
  } = options;

  const events: AgentEvent[] = [];
  for (let i = 0; i < count; i++) {
    const step = SCRIPT[i % SCRIPT.length]!;
    events.push({
      id: `evt_sample_${String(i).padStart(5, '0')}`,
      ts: new Date(start.getTime() + i * stepMs).toISOString(),
      source: 'sample',
      provider: 'anthropic',
      workspace,
      project,
      session,
      agent: step.agent,
      kind: step.kind,
      summary: step.summary,
      status: step.status ?? 'ok',
      usage: step.usage ?? null,
      durationMs: step.durationMs ?? null,
      model: step.kind === 'usage' ? 'claude-sonnet-5-5' : null,
    });
  }
  return events;
}
