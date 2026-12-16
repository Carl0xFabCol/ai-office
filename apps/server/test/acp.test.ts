import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { flowSchema, missingKey, step } from '@ai-office/shared';
import {
  agentLaunch,
  cleanEnv,
  decide,
  geminiBus,
  openRouterModel,
  runAgent,
  type AgentLaunch,
} from '../src/adapters/acp.js';
import { normalizeUsage } from '../src/adapters/telemetry.js';

const fake = fileURLToPath(new URL('./fixtures/fake-acp-agent.mjs', import.meta.url));
const launch = (env: NodeJS.ProcessEnv = {}): AgentLaunch => ({
  file: process.execPath,
  args: [fake],
  env: { ...cleanEnv(), ...env },
  auth: 'clave',
});
const task = (prompt: string, write: boolean, resume?: string) => {
  const onThread = vi.fn();
  const onUsage = vi.fn();
  return {
    onThread,
    onUsage,
    task: {
      engine: 'claude-agent' as const,
      cwd: process.cwd(),
      step: { ...step('a', 'Agente', 'claude-agent'), write },
      prompt,
      keys: {},
      resume,
      onThread,
      onUsage,
    },
  };
};

describe('Agentes ACP', () => {
  it('ejecuta un turno, aplica la política de permisos y comunica el consumo', async () => {
    const { task: t, onThread, onUsage } = task('hola', true);
    const out = await runAgent(
      AbortSignal.timeout(10000),
      t,
      launch({ ANTHROPIC_AUTH_TOKEN: 'x' }),
    );
    expect(out).toBe('Resultado: read=si,edit=si,execute=no auth=clave fs=denegado env=or');
    expect(onThread).toHaveBeenCalledWith('nueva');
    const [raw, model] = onUsage.mock.calls[0]!;
    expect(model).toBe('modelo-falso');
    expect(normalizeUsage(raw)).toEqual({ in: 7, out: 3, cacheRead: 2, cacheWrite: 0, usd: 0.5 });
  });
  it('en solo lectura rechaza las ediciones', async () => {
    const { task: t } = task('hola', false);
    expect(await runAgent(AbortSignal.timeout(10000), t, launch())).toContain(
      'read=si,edit=no,execute=no',
    );
    expect(decide('delete', false)).toBe('reject');
    expect(decide('fetch', true)).toBe('reject');
  });
  it('monta el bus de AI Office y permite solo sus herramientas', async () => {
    const mcp = { name: 'ai-office', command: 'node', args: ['bus.mjs'], env: { A: '1', B: '2' } };
    const { task: t } = task('hola', false);
    expect(await runAgent(AbortSignal.timeout(10000), { ...t, mcp }, launch())).toContain(
      'mcp=ai-office:2',
    );
    expect(decide('other', false, { title: 'mcp__ai-office__ask_role' })).toBe('allow');
    expect(decide('other', false, { title: 'mcp__otro__ask_role' })).toBe('reject');
    const gemini = { 'gemini-cli': { mcp: { server_name: 'ai-office' } } };
    expect(decide('other', false, { title: 'ask_role(role: qa)', _meta: gemini })).toBe('allow');
    expect(decide('execute', true, { title: 'ai-office' })).toBe('reject');
    const folder = mkdtempSync(join(tmpdir(), 'ai-office-gemini-'));
    try {
      const g = { engine: 'gemini-cli' as const, mcp, cwd: folder };
      expect(geminiBus(g)).toBe(true);
      expect(geminiBus({ ...g, engine: 'claude-agent' })).toBe(false);
      mkdirSync(join(folder, '.gemini'));
      // Con configuración propia de Gemini en el proyecto no se confía en la carpeta.
      expect(geminiBus(g)).toBe(false);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
  it('recupera la sesión sin mezclar el historial en el resultado', async () => {
    const { task: t, onThread } = task('hola', false, 'anterior');
    const out = await runAgent(AbortSignal.timeout(10000), t, launch());
    expect(onThread).toHaveBeenCalledWith('anterior');
    expect(out).not.toContain('historial');
  });
  it('interrumpe el turno al cancelar', async () => {
    const { task: t } = task('espera', false);
    const controller = new AbortController();
    const running = runAgent(controller.signal, t, launch());
    setTimeout(() => controller.abort(), 500);
    await expect(running).rejects.toThrow('Turno interrumpido');
  });
  it('traduce los modelos de Claude al formato de OpenRouter', () => {
    expect(openRouterModel('claude-sonnet-5-5')).toBe('anthropic/claude-sonnet-5.5');
    expect(openRouterModel('claude-opus-5')).toBe('anthropic/claude-opus-5');
    expect(openRouterModel('anthropic/claude-haiku-5.5')).toBe('anthropic/claude-haiku-5.5');
    expect(openRouterModel('')).toBe('');
  });
  it('pasa a cada agente solo la clave de su proveedor', () => {
    const before = { ...process.env };
    process.env.OTRA_API_KEY = 'secreta';
    const home = mkdtempSync(join(tmpdir(), 'ai-office-agente-'));
    process.env.AI_OFFICE_HOME = home;
    process.env.CLAUDE_CONFIG_DIR = 'C:/usuario/.claude';
    process.env.OTEL_EXPORTER_OTLP_ENDPOINT = 'http://127.0.0.1:4100';
    process.env.ANTHROPIC_API_KEY = 'heredada';
    try {
      const s = step('a', 'Agente', 'claude-agent');
      const viaOpenRouter = agentLaunch({
        engine: 'claude-agent',
        step: s,
        keys: { openrouter: 'or' },
      });
      expect(viaOpenRouter.env).toMatchObject({
        ANTHROPIC_BASE_URL: 'https://openrouter.ai/api',
        ANTHROPIC_AUTH_TOKEN: 'or',
        ANTHROPIC_API_KEY: '',
      });
      expect(viaOpenRouter.env.OTRA_API_KEY).toBeUndefined();
      expect(viaOpenRouter.env.CLAUDE_CONFIG_DIR).toBe(join(home, 'agents', 'claude'));
      expect(viaOpenRouter.env.OTEL_EXPORTER_OTLP_ENDPOINT).toBeUndefined();
      const direct = agentLaunch({
        engine: 'claude-agent',
        step: { ...s, model: 'claude-sonnet-5-5' },
        keys: { anthropic: 'an', openrouter: 'or' },
      });
      expect(direct.env).toMatchObject({
        ANTHROPIC_API_KEY: 'an',
        ANTHROPIC_MODEL: 'claude-sonnet-5-5',
      });
      expect(direct.env.ANTHROPIC_BASE_URL).toBeUndefined();
      const named = agentLaunch({
        engine: 'claude-agent',
        step: { ...s, model: 'claude-opus-5-5' },
        keys: { openrouter: 'or' },
      });
      expect(named.env.ANTHROPIC_MODEL).toBe('anthropic/claude-opus-5.5');
      const gemini = agentLaunch({
        engine: 'gemini-cli',
        step: { ...step('g', 'Docs', 'gemini-cli'), model: 'gemini-3.5-flash-lite' },
        keys: { gemini: 'ge', openrouter: 'or' },
      });
      expect(gemini.env.GEMINI_API_KEY).toBe('ge');
      expect(gemini.env.ANTHROPIC_AUTH_TOKEN).toBeUndefined();
      expect(gemini.args).toContain('--acp');
      expect(gemini.args.slice(-2)).toEqual(['--model', 'gemini-3.5-flash-lite']);
      expect(gemini.auth).toBe('gemini-api-key');
      expect(() => agentLaunch({ engine: 'gemini-cli', step: s, keys: {} })).toThrow('Gemini');
    } finally {
      process.env = before;
      rmSync(home, { recursive: true, force: true });
    }
  });
  it('admite escritura en los agentes y exige su clave', () => {
    const write = { ...step('a', 'Agente', 'gemini-cli'), write: true };
    expect(flowSchema.safeParse({ name: 'F', parallel: 1, steps: [write] }).success).toBe(true);
    const api = { ...step('b', 'API', 'gemini'), model: 'm', write: true };
    expect(flowSchema.safeParse({ name: 'F', parallel: 1, steps: [api] }).success).toBe(false);
    expect(missingKey('claude-agent', ['openrouter'])).toBe(false);
    expect(missingKey('claude-agent', ['gemini'])).toBe(true);
    expect(missingKey('codex', [])).toBe(false);
  });
});
