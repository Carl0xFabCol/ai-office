import { HOOKS_WITH_MATCHER, SUBSCRIBED_HOOKS } from '../adapters/claude-code/hooks.js';

/**
 * Funciones puras para añadir o quitar la configuración de AI Office en el
 * `settings.json` de usuario de Claude Code. Solo tocan lo que es nuestro: los
 * hooks cuya URL apunta al receptor local y las variables de telemetría de logs.
 */

export type Settings = Record<string, unknown>;

export interface InstallOptions {
  port: number;
  token: string;
  /** Sustituye una configuración de telemetría de logs que no sea nuestra. */
  force?: boolean;
}

export interface InstallResult {
  settings: Settings;
  /** Variables que ya apuntaban a otro destino y no se han tocado. */
  conflicts: string[];
}

const OUR_HOOK_URL = /^http:\/\/127\.0\.0\.1:\d+\/hooks$/;
const OUR_LOGS_ENDPOINT = /^http:\/\/127\.0\.0\.1:\d+\/v1\/logs$/;

interface HookHandler {
  type?: string;
  url?: string;
  [key: string]: unknown;
}
interface MatcherGroup {
  matcher?: string;
  hooks?: HookHandler[];
  [key: string]: unknown;
}

const isOurHandler = (h: HookHandler) =>
  h.type === 'http' && typeof h.url === 'string' && OUR_HOOK_URL.test(h.url);

function cloneSettings(settings: Settings): Settings {
  return structuredClone(settings);
}

function withoutOurHooks(hooks: Record<string, MatcherGroup[]>): Record<string, MatcherGroup[]> {
  const result: Record<string, MatcherGroup[]> = {};
  for (const [event, groups] of Object.entries(hooks)) {
    if (!Array.isArray(groups)) {
      result[event] = groups;
      continue;
    }
    const kept = groups
      .map((group) => ({ ...group, hooks: (group.hooks ?? []).filter((h) => !isOurHandler(h)) }))
      .filter((group) => group.hooks.length > 0);
    if (kept.length > 0) result[event] = kept;
  }
  return result;
}

export function telemetryEnv(port: number, token: string): Record<string, string> {
  return {
    CLAUDE_CODE_ENABLE_TELEMETRY: '1',
    OTEL_LOGS_EXPORTER: 'otlp',
    OTEL_EXPORTER_OTLP_LOGS_PROTOCOL: 'http/json',
    OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: `http://127.0.0.1:${port}/v1/logs`,
    OTEL_EXPORTER_OTLP_LOGS_HEADERS: `Authorization=Bearer ${token}`,
    OTEL_LOGS_EXPORT_INTERVAL: '2000',
  };
}

export function installSettings(input: Settings, options: InstallOptions): InstallResult {
  const settings = cloneSettings(input);
  const conflicts: string[] = [];

  const hooks = withoutOurHooks((settings.hooks as Record<string, MatcherGroup[]>) ?? {});
  const handler: HookHandler = {
    type: 'http',
    url: `http://127.0.0.1:${options.port}/hooks`,
    headers: { Authorization: `Bearer ${options.token}` },
    timeout: 5,
    onFailure: 'continue',
  };
  for (const event of SUBSCRIBED_HOOKS) {
    const group: MatcherGroup = HOOKS_WITH_MATCHER.has(event)
      ? { matcher: '*', hooks: [handler] }
      : { hooks: [handler] };
    hooks[event] = [...(hooks[event] ?? []), group];
  }
  settings.hooks = hooks;

  const env = { ...((settings.env as Record<string, string>) ?? {}) };
  const currentEndpoint = env.OTEL_EXPORTER_OTLP_LOGS_ENDPOINT;
  const foreignLogs =
    (env.OTEL_LOGS_EXPORTER !== undefined && env.OTEL_LOGS_EXPORTER !== 'otlp') ||
    (currentEndpoint !== undefined && !OUR_LOGS_ENDPOINT.test(currentEndpoint));
  if (foreignLogs && !options.force) {
    conflicts.push('OTEL_LOGS_EXPORTER', 'OTEL_EXPORTER_OTLP_LOGS_ENDPOINT');
  } else {
    Object.assign(env, telemetryEnv(options.port, options.token));
  }
  settings.env = env;

  return { settings, conflicts };
}

export function uninstallSettings(input: Settings): Settings {
  const settings = cloneSettings(input);
  if (settings.hooks && typeof settings.hooks === 'object') {
    const hooks = withoutOurHooks(settings.hooks as Record<string, MatcherGroup[]>);
    if (Object.keys(hooks).length > 0) settings.hooks = hooks;
    else delete settings.hooks;
  }
  const env = settings.env as Record<string, string> | undefined;
  if (env && OUR_LOGS_ENDPOINT.test(env.OTEL_EXPORTER_OTLP_LOGS_ENDPOINT ?? '')) {
    for (const key of Object.keys(telemetryEnv(0, ''))) {
      if (key !== 'CLAUDE_CODE_ENABLE_TELEMETRY' || !env.OTEL_METRICS_EXPORTER) delete env[key];
    }
    if (Object.keys(env).length === 0) delete settings.env;
  }
  return settings;
}

export interface HooksStatus {
  installed: boolean;
  /** Algún hook nuestro apunta a otro puerto o lleva otro token. */
  outdated: boolean;
}

/** Comprueba si los hooks de AI Office están instalados y al día. */
export function hooksStatus(settings: Settings, port: number, token: string): HooksStatus {
  const hooks = settings.hooks;
  if (!hooks || typeof hooks !== 'object') return { installed: false, outdated: false };
  const ours = Object.values(hooks as Record<string, MatcherGroup[]>)
    .filter(Array.isArray)
    .flatMap((groups) => groups.flatMap((g) => g.hooks ?? []))
    .filter(isOurHandler);
  const expectedUrl = `http://127.0.0.1:${port}/hooks`;
  const outdated = ours.some((h) => {
    const headers = (h.headers ?? {}) as Record<string, string>;
    return h.url !== expectedUrl || headers.Authorization !== `Bearer ${token}`;
  });
  return { installed: ours.length > 0, outdated };
}
