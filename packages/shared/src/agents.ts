import { z } from 'zod';
import { acpEngines, apiEngines } from './factory.js';

/**
 * Un agente es quién hace el trabajo: proveedor, modelo y credencial. Un rol es qué se hace.
 * Cada rol apunta a un agente, y los pasos de un flujo pueden apuntar a un rol: cambiar el
 * agente de un rol cambia el proveedor sin tocar el flujo.
 */
export const agentEngines = ['codex', ...acpEngines, ...apiEngines] as const;
export type AgentEngine = (typeof agentEngines)[number];

export const AGENT_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

export const agentSchema = z.object({
  id: z.string().regex(AGENT_ID, 'Usa minúsculas, números y guiones (máximo 40)'),
  name: z.string().trim().min(1).max(60),
  engine: z.enum(agentEngines),
  /** Vacío usa el modelo predeterminado del ejecutor. */
  model: z.string().trim().max(128),
});
export type Agent = z.infer<typeof agentSchema>;

export const agentListSchema = z
  .array(agentSchema)
  .max(50)
  .refine((list) => new Set(list.map((a) => a.id)).size === list.length, 'Hay agentes repetidos');

export const DEFAULT_AGENTS: Agent[] = [
  { id: 'claude-opus', name: 'Claude Opus 5.5', engine: 'claude-agent', model: 'claude-opus-5-5' },
  {
    id: 'claude-sonnet',
    name: 'Claude Sonnet 5.5',
    engine: 'claude-agent',
    model: 'claude-sonnet-5-5',
  },
  { id: 'codex', name: 'Codex (ChatGPT)', engine: 'codex', model: '' },
  {
    id: 'gemini-flash',
    name: 'Gemini Flash-Lite',
    engine: 'gemini-cli',
    model: 'gemini-3.5-flash-lite',
  },
];

/** Asignación inicial de los roles por defecto. */
export const DEFAULT_ROLE_AGENTS: Record<string, string> = {
  coordinador: 'claude-sonnet',
  arquitecto: 'claude-opus',
  'dev-contratos': 'codex',
  'dev-dapp': 'codex',
  qa: 'claude-sonnet',
  auditor: 'claude-opus',
  devops: 'codex',
};
