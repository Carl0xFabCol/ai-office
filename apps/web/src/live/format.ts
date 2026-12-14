import { MAIN_AGENT_ID } from '@ai-office/shared';

const numberFormat = new Intl.NumberFormat('es-ES');
const usdFormat = new Intl.NumberFormat('es-ES', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export const formatTokens = (n: number) => numberFormat.format(Math.round(n));
export const formatUsd = (n: number) => usdFormat.format(n);

const providers = new Map([
  ['anthropic', 'Anthropic'],
  ['openai', 'OpenAI'],
  ['gemini', 'Gemini'],
  ['openrouter', 'OpenRouter'],
  ['groq', 'Groq'],
  ['codex', 'Codex · ChatGPT'],
  ['claude-agent', 'Claude · agente'],
  ['gemini-cli', 'Gemini CLI'],
]);

export const providerLabel = (id: string) => providers.get(id) ?? id;

export function agentLabel(agent: { id: string; type: string | null }): string {
  if (agent.id === MAIN_AGENT_ID) return agent.type ?? 'Agente principal';
  return agent.type ?? 'Subagente';
}

export function projectName(path: string): string {
  const parts = path.replace(/\\/g, '/').split('/').filter(Boolean);
  return parts.at(-1) ?? path;
}

export function timeAgo(iso: string, now: number): string {
  const seconds = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (seconds < 5) return 'ahora';
  if (seconds < 60) return `hace ${seconds} s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  return `hace ${Math.round(hours / 24)} d`;
}

export function clockTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('es-ES', { hour12: false });
}
