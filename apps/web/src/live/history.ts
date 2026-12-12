import type {
  ConversationMessage,
  ConversationPage,
  HistoryProject,
  HistorySession,
  Preferences,
} from '@ai-office/shared';

/**
 * Historial de sesiones (proyectos, sesiones pasadas y conversaciones). No llega por el canal
 * en vivo: se pide al abrir cada vista. En la demostración se usan datos de ejemplo.
 */
export interface HistoryClient {
  /** La demostración no puede cambiar preferencias. */
  canEdit: boolean;
  projects(): Promise<HistoryProject[]>;
  sessions(project: string): Promise<HistorySession[]>;
  /** Sin `offset`, la última página. */
  conversation(id: string, offset?: number): Promise<ConversationPage>;
  preferences(): Promise<Preferences>;
  setPreferences(input: Preferences): Promise<Preferences>;
}

export const PAGE_SIZE = 150;

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method,
    ...(body === undefined
      ? {}
      : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(data.error ?? `Error ${response.status}`);
  return data;
}

export const serverHistory: HistoryClient = {
  canEdit: true,
  async projects() {
    return (await call<{ projects: HistoryProject[] }>('GET', '/api/projects')).projects;
  },
  async sessions(project) {
    const url = `/api/projects/sessions?path=${encodeURIComponent(project)}`;
    return (await call<{ sessions: HistorySession[] }>('GET', url)).sessions;
  },
  async conversation(id, offset) {
    const query = `limit=${PAGE_SIZE}${offset === undefined ? '' : `&offset=${offset}`}`;
    return call<ConversationPage>(
      'GET',
      `/api/sessions/${encodeURIComponent(id)}/messages?${query}`,
    );
  },
  async preferences() {
    return call<Preferences>('GET', '/api/preferences');
  },
  async setPreferences(input) {
    return call<Preferences>('PUT', '/api/preferences', input);
  },
};

// Demostración -----------------------------------------------------------------------------

const ROOT = 'C:\\Users\\demo\\Proyectos';
const DEMO_PROJECT = `${ROOT}\\tienda-web3`;
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();

function demoSessions(): HistorySession[] {
  const base = {
    project: DEMO_PROJECT,
    gitBranch: 'main',
    model: 'claude-opus',
    cacheWrite: 0,
    pullRequests: [] as string[],
  };
  return [
    {
      ...base,
      id: '7d1c2a40-0000-4000-8000-000000000001',
      title: 'Contrato de pagos y pruebas',
      firstPrompt: 'Escribe el contrato de pagos con sus pruebas',
      createdAt: minutesAgo(40),
      lastActivity: minutesAgo(1),
      messages: 6,
      tokensIn: 1_200,
      tokensOut: 18_400,
      cacheRead: 420_000,
      usd: 1.84,
      open: 'busy',
    },
    {
      ...base,
      id: '7d1c2a40-0000-4000-8000-000000000002',
      title: 'Revisión de seguridad del marketplace',
      firstPrompt: 'Revisa la seguridad del marketplace antes de desplegar',
      createdAt: minutesAgo(60 * 26),
      lastActivity: minutesAgo(60 * 24),
      gitBranch: 'auditoria',
      messages: 42,
      tokensIn: 3_100,
      tokensOut: 52_000,
      cacheRead: 2_300_000,
      usd: 6.12,
      pullRequests: ['https://github.com/ejemplo/tienda-web3/pull/12'],
      open: null,
    },
  ];
}

const DEMO_MESSAGES: ConversationMessage[] = [
  {
    id: 'm1',
    role: 'user',
    ts: minutesAgo(40),
    model: null,
    blocks: [{ kind: 'text', text: 'Escribe el contrato de pagos con sus pruebas' }],
  },
  {
    id: 'm2',
    role: 'assistant',
    ts: minutesAgo(39),
    model: 'claude-opus',
    blocks: [
      { kind: 'text', text: 'Primero miro cómo está organizado el proyecto.' },
      {
        kind: 'tool',
        tool: {
          id: 't1',
          name: 'Glob',
          label: 'contracts/**/*.sol',
          input: '{\n  "pattern": "contracts/**/*.sol"\n}',
          result: 'contracts/Token.sol\ncontracts/Marketplace.sol',
          isError: false,
        },
      },
      {
        kind: 'tool',
        tool: {
          id: 't2',
          name: 'Agent',
          label: 'auditor-seguridad: Revisar riesgos de reentrada',
          input: '{\n  "subagent_type": "auditor-seguridad"\n}',
          result: 'Sin riesgos de reentrada si se usa el patrón checks-effects-interactions.',
          isError: false,
        },
      },
    ],
  },
  {
    id: 'm3',
    role: 'assistant',
    ts: minutesAgo(30),
    model: 'claude-opus',
    blocks: [
      {
        kind: 'tool',
        tool: {
          id: 't3',
          name: 'Bash',
          label: 'forge test',
          input: '{\n  "command": "forge test"\n}',
          result: 'Ran 12 tests: 11 passed, 1 failed',
          isError: true,
        },
      },
      { kind: 'text', text: 'Falla una prueba de devolución. La corrijo y vuelvo a ejecutar.' },
    ],
  },
  {
    id: 'm4',
    role: 'user',
    ts: minutesAgo(5),
    model: null,
    blocks: [{ kind: 'text', text: 'Añade también un evento al reembolsar' }],
  },
  {
    id: 'm5',
    role: 'assistant',
    ts: minutesAgo(1),
    model: 'claude-opus',
    blocks: [
      { kind: 'text', text: 'Hecho: `Refunded(address,uint256)` y su prueba. Todo en verde.' },
    ],
  },
];

export const demoHistory: HistoryClient = {
  canEdit: false,
  async projects() {
    return [
      {
        path: DEMO_PROJECT,
        name: 'tienda-web3',
        sessions: 2,
        open: 1,
        lastActivity: minutesAgo(1),
        inRoot: true,
        exists: true,
        git: true,
      },
      {
        path: `${ROOT}\\landing`,
        name: 'landing',
        sessions: 0,
        open: 0,
        lastActivity: null,
        inRoot: true,
        exists: true,
        git: false,
      },
    ];
  },
  async sessions(project) {
    return project === DEMO_PROJECT ? demoSessions() : [];
  },
  async conversation(id) {
    const session = demoSessions().find((s) => s.id === id) ?? demoSessions()[0]!;
    const messages = session.open ? DEMO_MESSAGES : DEMO_MESSAGES.slice(0, 2);
    return { session, total: messages.length, offset: 0, messages };
  },
  async preferences() {
    return { projectsRoot: ROOT };
  },
  setPreferences() {
    return Promise.reject(new Error('En la demostración no se guardan preferencias'));
  },
};
