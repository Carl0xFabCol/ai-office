import { describe, expect, it, vi } from 'vitest';
import { step } from '@ai-office/shared';
import { execute, httpError } from '../src/adapters/factory.js';

describe('Pasos de API de texto', () => {
  it('limita la salida para que OpenRouter no reserve el máximo del modelo', async () => {
    const request = vi.fn<typeof fetch>(async () =>
      Response.json({ choices: [{ message: { content: 'listo' } }] }),
    );
    vi.stubGlobal('fetch', request);
    try {
      const result = await execute({
        step: { ...step('s', 'Paso', 'openrouter'), model: 'anthropic/claude-sonnet-5.5' },
        cwd: '.',
        prompt: 'hola',
        signal: AbortSignal.timeout(5000),
        keys: { openrouter: 'clave' },
        onThread: () => {},
      });
      expect(result).toBe('listo');
      const body = JSON.parse(String(request.mock.calls[0]![1]!.body)) as { max_tokens: number };
      expect(body.max_tokens).toBe(4096);
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('explica los códigos HTTP habituales', () => {
    expect(httpError(402)).toContain('Saldo insuficiente');
    expect(httpError(429)).toContain('cuota');
    expect(httpError(503)).toContain('no está disponible');
    expect(httpError(418)).toContain('Revisa la clave');
  });
});
