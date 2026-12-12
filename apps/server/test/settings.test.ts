import { describe, expect, it } from 'vitest';
import { installSettings, uninstallSettings } from '../src/cli/settings.js';

const options = { port: 4100, token: 't'.repeat(64) };

const userSettings = {
  model: 'opus',
  hooks: {
    PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'mi-script.sh' }] }],
  },
  env: { MI_VARIABLE: '1' },
};

describe('installSettings', () => {
  it('añade los hooks sin tocar los del usuario', () => {
    const { settings, conflicts } = installSettings(userSettings, options);
    const hooks = settings.hooks as Record<
      string,
      { matcher?: string; hooks: { url?: string; command?: string }[] }[]
    >;
    expect(conflicts).toEqual([]);
    expect(hooks.PreToolUse).toHaveLength(2);
    expect(hooks.PreToolUse?.[0]?.hooks[0]?.command).toBe('mi-script.sh');
    expect(hooks.PreToolUse?.[1]).toMatchObject({
      matcher: '*',
      hooks: [
        { type: 'http', url: 'http://127.0.0.1:4100/hooks', onFailure: 'continue', timeout: 5 },
      ],
    });
    expect(hooks.Stop?.[0]).not.toHaveProperty('matcher');
    expect(settings.model).toBe('opus');
    expect(settings.env).toMatchObject({
      MI_VARIABLE: '1',
      CLAUDE_CODE_ENABLE_TELEMETRY: '1',
      OTEL_EXPORTER_OTLP_LOGS_PROTOCOL: 'http/json',
      OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: 'http://127.0.0.1:4100/v1/logs',
    });
    expect(JSON.stringify(settings.env)).not.toContain('OTEL_LOG_USER_PROMPTS');
  });

  it('es idempotente', () => {
    const once = installSettings(userSettings, options).settings;
    const twice = installSettings(once, options).settings;
    expect(twice).toEqual(once);
  });

  it('no pisa una telemetría de logs que apunta a otro sitio salvo con force', () => {
    const foreign = {
      env: {
        OTEL_LOGS_EXPORTER: 'otlp',
        OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: 'https://collector.empresa.com/v1/logs',
      },
    };
    const result = installSettings(foreign, options);
    expect(result.conflicts.length).toBeGreaterThan(0);
    expect((result.settings.env as Record<string, string>).OTEL_EXPORTER_OTLP_LOGS_ENDPOINT).toBe(
      'https://collector.empresa.com/v1/logs',
    );
    const forced = installSettings(foreign, { ...options, force: true });
    expect((forced.settings.env as Record<string, string>).OTEL_EXPORTER_OTLP_LOGS_ENDPOINT).toBe(
      'http://127.0.0.1:4100/v1/logs',
    );
  });

  it('no modifica el objeto de entrada', () => {
    const copy = structuredClone(userSettings);
    installSettings(userSettings, options);
    expect(userSettings).toEqual(copy);
  });
});

describe('uninstallSettings', () => {
  it('deja la configuración del usuario como estaba', () => {
    const installed = installSettings(userSettings, options).settings;
    expect(uninstallSettings(installed)).toEqual(userSettings);
  });

  it('elimina claves vacías', () => {
    const installed = installSettings({}, options).settings;
    expect(uninstallSettings(installed)).toEqual({});
  });
});
