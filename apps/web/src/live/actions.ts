import { DEFAULT_AGENTS, type Agent, type PhaseInput, type RoleInput } from '@ai-office/shared';
import { advanceAll, evaluateAll, localPipeline, localRoles } from './pipeline.js';
import type { LiveState } from './state.js';

/**
 * Acciones de roles y pipeline. Con el servicio, cada acción llama a la API y el
 * resultado llega por el canal en vivo; en la demostración se aplican en memoria.
 */

export interface RoleFileStatus {
  id: string;
  path: string;
  state: 'missing' | 'same' | 'different';
}

export interface OfficeActions {
  /** Sin servicio no se pueden leer ni escribir archivos del proyecto. */
  canUseFiles: boolean;
  createRole(input: RoleInput): Promise<void>;
  updateRole(input: RoleInput): Promise<void>;
  deleteRole(id: string, project: string | null): Promise<void>;
  roleFiles(project: string): Promise<RoleFileStatus[]>;
  writeRoleFiles(project: string): Promise<string[]>;
  importRole(id: string, project: string): Promise<void>;
  listAgents(): Promise<Agent[]>;
  saveAgents(agents: Agent[]): Promise<Agent[]>;
  assignAgent(role: string, agent: string | null): Promise<void>;
  createDefaultPipeline(project: string): Promise<void>;
  createPhase(project: string, input: PhaseInput): Promise<void>;
  updatePhase(id: string, input: PhaseInput): Promise<void>;
  deletePhase(id: string): Promise<void>;
  approvePhase(id: string): Promise<void>;
  activatePhase(id: string): Promise<void>;
}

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

const q = (project: string) => `project=${encodeURIComponent(project)}`;

export const serverActions: OfficeActions = {
  canUseFiles: true,
  async createRole(input) {
    await call('POST', '/api/roles', input);
  },
  async updateRole(input) {
    await call('PUT', `/api/roles/${input.id}`, input);
  },
  async deleteRole(id, project) {
    await call('DELETE', `/api/roles/${id}${project ? `?${q(project)}` : ''}`);
  },
  async roleFiles(project) {
    return (await call<{ files: RoleFileStatus[] }>('GET', `/api/roles/files?${q(project)}`)).files;
  },
  async writeRoleFiles(project) {
    return (await call<{ written: string[] }>('POST', '/api/roles/files', { project })).written;
  },
  async importRole(id, project) {
    await call('POST', `/api/roles/${id}/import`, { project });
  },
  async listAgents() {
    return (await call<{ agents: Agent[] }>('GET', '/api/agents')).agents;
  },
  async saveAgents(agents) {
    return (await call<{ agents: Agent[] }>('PUT', '/api/agents', { agents })).agents;
  },
  async assignAgent(role, agent) {
    await call('PUT', `/api/roles/${role}/agent`, { agent });
  },
  async createDefaultPipeline(project) {
    await call('POST', '/api/phases/default', { project });
  },
  async createPhase(project, input) {
    await call('POST', '/api/phases', { ...input, project });
  },
  async updatePhase(id, input) {
    await call('PUT', `/api/phases/${id}`, input);
  },
  async deletePhase(id) {
    await call('DELETE', `/api/phases/${id}`);
  },
  async approvePhase(id) {
    await call('POST', `/api/phases/${id}/approve`);
  },
  async activatePhase(id) {
    await call('POST', `/api/phases/${id}/activate`);
  },
};

type SetState = (fn: (s: LiveState) => LiveState) => void;

export function demoActions(setState: SetState): OfficeActions {
  const now = () => new Date().toISOString();
  const roles = (fn: (s: LiveState) => LiveState['roles']) =>
    setState((s) => ({ ...s, roles: fn(s) }));
  const phases = (fn: (s: LiveState) => ReturnType<typeof localPipeline.strip>[]) =>
    setState((s) => ({ ...s, phases: advanceAll(evaluateAll(fn(s), s.events), s.events, now()) }));
  const unavailable = () =>
    Promise.reject(new Error('En la demostración no se leen ni escriben archivos'));
  const strip = (s: LiveState) => s.phases.map(localPipeline.strip);
  let agents = DEFAULT_AGENTS;

  return {
    canUseFiles: false,
    async createRole(input) {
      // La vista comprueba antes que el id no exista; aquí un repetido se ignora.
      roles((s) =>
        s.roles.some((r) => r.id === input.id) ? s.roles : localRoles.create(s.roles, input, now()),
      );
    },
    async updateRole(input) {
      roles((s) => localRoles.update(s.roles, input, now()));
    },
    async deleteRole(id) {
      roles((s) => localRoles.remove(s.roles, id));
    },
    roleFiles: unavailable,
    writeRoleFiles: unavailable,
    importRole: unavailable,
    async listAgents() {
      return agents;
    },
    async saveAgents(list) {
      agents = list;
      const ids = new Set(list.map((a) => a.id));
      roles((s) => s.roles.map((r) => (r.agent && !ids.has(r.agent) ? { ...r, agent: null } : r)));
      return agents;
    },
    async assignAgent(role, agent) {
      roles((s) => localRoles.assign(s.roles, role, agent, now()));
    },
    async createDefaultPipeline(project) {
      phases((s) => localPipeline.createDefault(s.phases, project, now()));
    },
    async createPhase(project, input) {
      phases((s) => localPipeline.create(strip(s), project, input, now()));
    },
    async updatePhase(id, input) {
      phases((s) => localPipeline.update(strip(s), id, input));
    },
    async deletePhase(id) {
      phases((s) => localPipeline.remove(strip(s), id, now()));
    },
    async approvePhase(id) {
      phases((s) => localPipeline.approve(strip(s), id, now()));
    },
    async activatePhase(id) {
      phases((s) => localPipeline.activate(strip(s), id, now()));
    },
  };
}
