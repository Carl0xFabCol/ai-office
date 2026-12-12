import { describe, expect, it } from 'vitest';
import { agentEventSchema } from '@ai-office/shared';
import { hookToEvent, InvalidHookError } from '../src/adapters/claude-code/hooks.js';
import { hooks, SECRET_PROMPT } from './fixtures/hooks.js';

const ctx = {
  workspace: 'local',
  now: () => new Date('2026-12-12T14:00:00.000Z'),
  newId: () => 'x',
};

describe('hookToEvent', () => {
  it('produce eventos válidos para todos los hooks de ejemplo', () => {
    for (const [name, input] of Object.entries(hooks)) {
      const event = hookToEvent(input, ctx);
      if (name === 'idle') {
        expect(event).toBeNull();
        continue;
      }
      expect(event, name).not.toBeNull();
      expect(agentEventSchema.safeParse(event).success, name).toBe(true);
    }
  });

  it('asigna tipo, proyecto, sesión y resumen', () => {
    expect(hookToEvent(hooks.sessionStart, ctx)).toMatchObject({
      kind: 'session.started',
      project: '/Users/dev/dex-staking',
      session: 'ses-1',
      model: 'claude-opus-5-5',
      agent: { id: null },
    });
    expect(hookToEvent(hooks.preEdit, ctx)).toMatchObject({
      kind: 'tool.started',
      summary: 'Edit contracts/StakingPool.sol +4 −2',
    });
    expect(hookToEvent(hooks.bashFailure, ctx)).toMatchObject({
      kind: 'tool.finished',
      status: 'error',
      summary: 'Bash (pruebas): Ejecutar tests: falló (código 1)',
      durationMs: 4187,
    });
    expect(hookToEvent(hooks.permission, ctx)).toMatchObject({
      kind: 'approval.requested',
      status: 'pending',
    });
  });

  it('identifica al subagente', () => {
    expect(hookToEvent(hooks.subagentTool, ctx)?.agent).toEqual({
      id: 'agent-abc',
      parent: null,
      type: 'Explore',
      role: null,
    });
    expect(hookToEvent(hooks.subagentStop, ctx)).toMatchObject({ kind: 'agent.ended' });
  });

  it('nunca copia el texto de prompts, respuestas ni errores', () => {
    for (const input of Object.values(hooks)) {
      const event = hookToEvent(input, ctx);
      expect(JSON.stringify(event)).not.toContain('0xDEADBEEF');
    }
    expect(hookToEvent(hooks.userPrompt, ctx)?.summary).toBe(
      `Prompt de ${SECRET_PROMPT.length} caracteres`,
    );
  });

  it('rechaza cuerpos que no son hooks', () => {
    expect(() => hookToEvent('hola', ctx)).toThrow(InvalidHookError);
    expect(() => hookToEvent({ hook_event_name: 'Stop' }, ctx)).toThrow(InvalidHookError);
  });
});
