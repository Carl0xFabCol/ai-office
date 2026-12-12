import { describe, expect, it } from 'vitest';
import { agentEventSchema, generateSampleEvents, parseAgentEvent } from './index.js';

describe('generateSampleEvents', () => {
  it('produce eventos válidos según el esquema común', () => {
    const events = generateSampleEvents({ count: 45 });
    expect(events).toHaveLength(45);
    for (const event of events) {
      expect(() => parseAgentEvent(event)).not.toThrow();
    }
  });

  it('es determinista', () => {
    expect(generateSampleEvents()).toEqual(generateSampleEvents());
  });

  it('enlaza subagentes con su agente padre', () => {
    const events = generateSampleEvents();
    const tester = events.find((e) => e.agent.type === 'test-runner');
    expect(tester?.agent.parent).toBe('a1c0ntr4');
  });
});

describe('agentEventSchema', () => {
  it('rechaza resúmenes largos para no guardar texto completo', () => {
    const [event] = generateSampleEvents({ count: 1 });
    const result = agentEventSchema.safeParse({ ...event, summary: 'x'.repeat(281) });
    expect(result.success).toBe(false);
  });

  it('rechaza tipos de evento desconocidos', () => {
    const [event] = generateSampleEvents({ count: 1 });
    const result = agentEventSchema.safeParse({ ...event, kind: 'otra.cosa' });
    expect(result.success).toBe(false);
  });
});
