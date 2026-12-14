import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { AppSettings, BudgetStatus, ImportResult } from '@ai-office/shared';
import { transcriptToEvents } from '../src/adapters/claude-code/import.js';
import { parseLines } from '../src/adapters/claude-code/history.js';
import { buildApp } from '../src/app.js';
import { openDb, type OpenedDb } from '../src/db/client.js';
import { hooks, SECRET_PROMPT } from './fixtures/hooks.js';

const TOKEN = 'b'.repeat(64);
const local = { host: '127.0.0.1:4100' };
const auth = { ...local, authorization: `Bearer ${TOKEN}` };
const SESSION = '11111111-2222-4333-8444-555555555555';
const LIVE_SESSION = '99999999-2222-4333-8444-555555555555';
const PROJECT = '/Users/dev/dex-staking';

let opened: OpenedDb;
let app: FastifyInstance;
let claudeDir: string;
let webDir: string;
let clock: number;

/** Transcript sintético con el formato de Claude Code. */
function transcript(session: string): string {
  const line = (o: object) => JSON.stringify({ sessionId: session, cwd: PROJECT, ...o });
  return [
    line({
      type: 'user',
      uuid: 'u1',
      timestamp: '2026-12-10T10:00:00.000Z',
      isSidechain: false,
      message: { role: 'user', content: SECRET_PROMPT },
    }),
    line({
      type: 'assistant',
      uuid: 'a1',
      timestamp: '2026-12-10T10:00:05.000Z',
      message: {
        id: 'msg_1',
        model: 'claude-opus-5-5',
        content: [
          { type: 'text', text: 'Voy a mirar el contrato' },
          {
            type: 'tool_use',
            id: 'toolu_1',
            name: 'Read',
            input: { file_path: `${PROJECT}/contracts/Pool.sol` },
          },
          {
            type: 'tool_use',
            id: 'toolu_2',
            name: 'Bash',
            input: { command: 'forge test --match-test x', description: 'Ejecutar tests' },
          },
        ],
        usage: {
          input_tokens: 1000,
          output_tokens: 200,
          cache_read_input_tokens: 5000,
          cache_creation_input_tokens: 0,
        },
      },
    }),
    // Trozo repetido de la misma respuesta: no debe contar dos veces.
    line({
      type: 'assistant',
      uuid: 'a1b',
      timestamp: '2026-12-10T10:00:06.000Z',
      message: {
        id: 'msg_1',
        model: 'claude-opus-5-5',
        content: [],
        usage: {
          input_tokens: 1000,
          output_tokens: 250,
          cache_read_input_tokens: 5000,
          cache_creation_input_tokens: 0,
        },
      },
    }),
    line({
      type: 'user',
      uuid: 'u2',
      timestamp: '2026-12-10T10:00:10.000Z',
      message: {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'toolu_2',
            is_error: true,
            content: `Exit code 1 ${SECRET_PROMPT}`,
          },
        ],
      },
    }),
    line({
      type: 'assistant',
      uuid: 's1',
      timestamp: '2026-12-10T10:00:11.000Z',
      isSidechain: true,
      message: {
        id: 'msg_s',
        content: [{ type: 'tool_use', id: 't9', name: 'Grep', input: { pattern: 'x' } }],
      },
    }),
    line({ type: 'cost-state', totalCostUSD: 0.75 }),
    '{"línea a medio escribir',
  ].join('\n');
}

beforeEach(async () => {
  opened = openDb(':memory:');
  claudeDir = mkdtempSync(join(tmpdir(), 'aio-claude-'));
  webDir = mkdtempSync(join(tmpdir(), 'aio-web-'));
  mkdirSync(join(webDir, 'assets'));
  writeFileSync(join(webDir, 'index.html'), '<!doctype html><title>AI Office</title>');
  writeFileSync(join(webDir, 'assets', 'app-abc.js'), 'console.log(1)');
  clock = Date.parse('2026-12-12T12:00:00.000Z');
  app = buildApp({
    db: opened.db,
    token: TOKEN,
    claudeDir,
    webDir,
    port: 4100,
    home: '/datos',
    dbPath: '/datos/db.sqlite',
    now: () => new Date(clock),
  });
  await app.ready();
});
afterEach(async () => {
  await app.close();
  opened.close();
  rmSync(claudeDir, { recursive: true, force: true });
  rmSync(webDir, { recursive: true, force: true });
});

describe('origen de la app de escritorio', () => {
  it('publica la misma versión en el servicio, el escritorio y el instalador', async () => {
    const desktop = (file: string) =>
      readFileSync(new URL('../../desktop/' + file, import.meta.url), 'utf8');
    const { version } = JSON.parse(desktop('package.json'));
    expect(JSON.parse(desktop('src-tauri/tauri.conf.json')).version).toBe(version);
    expect(desktop('src-tauri/Cargo.toml')).toContain(`version = "${version}"`);
    const health = await app.inject({ url: '/health', headers: local });
    expect(health.json()).toEqual({ status: 'ok', version });
  });

  const withOrigin = (origin: string) =>
    app.inject({ method: 'GET', url: '/health', headers: { ...local, origin } });

  it('acepta la ventana de Tauri y el navegador local', async () => {
    for (const origin of [
      'http://tauri.localhost',
      'https://tauri.localhost',
      'tauri://localhost',
      'http://127.0.0.1:4100',
      'http://localhost:5173',
    ]) {
      expect((await withOrigin(origin)).statusCode, origin).toBe(200);
    }
  });

  it('rechaza webs externas aunque se parezcan', async () => {
    for (const origin of [
      'http://tauri.localhost.evil.com',
      'http://evil.tauri.localhost',
      'tauri://evil.com',
      'https://example.com',
      'null',
    ]) {
      expect((await withOrigin(origin)).statusCode, origin).toBe(403);
    }
  });
});

describe('interfaz servida por el servicio', () => {
  it('sirve index.html, los assets y la vuelta a index en rutas de la app', async () => {
    const root = await app.inject({ method: 'GET', url: '/', headers: local });
    expect(root.statusCode).toBe(200);
    expect(root.headers['content-type']).toContain('text/html');
    const asset = await app.inject({ method: 'GET', url: '/assets/app-abc.js', headers: local });
    expect(asset.headers['cache-control']).toContain('immutable');
    expect((await app.inject({ method: 'GET', url: '/proyectos', headers: local })).body).toContain(
      'AI Office',
    );
  });

  it('no sirve archivos fuera de la carpeta ni tapa la API', async () => {
    const outside = await app.inject({ method: 'GET', url: '/..%2f..%2fsecreto', headers: local });
    expect(outside.body).not.toContain('secreto');
    expect((await app.inject({ method: 'GET', url: '/api/nada', headers: local })).statusCode).toBe(
      404,
    );
  });
});

describe('ajustes', () => {
  it('muestra los datos del servicio y el estado de los hooks', async () => {
    const settings = (
      await app.inject({ method: 'GET', url: '/api/settings', headers: local })
    ).json() as AppSettings;
    expect(settings).toMatchObject({
      port: 4100,
      home: '/datos',
      claudeSettingsPath: join(claudeDir, 'settings.json'),
      hooksInstalled: false,
      budget: { dailyUsd: null, sessionUsd: null },
    });
  });

  it('instala y desinstala los hooks con el token, con copia de seguridad', async () => {
    const path = join(claudeDir, 'settings.json');
    writeFileSync(path, JSON.stringify({ theme: 'dark' }));
    const post = (action: string, headers: Record<string, string> = auth) =>
      app.inject({ method: 'POST', url: '/api/settings/hooks', headers, payload: { action } });

    expect((await post('install', local)).statusCode).toBe(401);
    const installed = (await post('install')).json();
    expect(installed).toMatchObject({ installed: true, conflicts: [] });
    expect(installed.backup).toMatch(/settings\.json\.bak-/);
    const written = JSON.parse(readFileSync(path, 'utf8'));
    expect(written.theme).toBe('dark');
    expect(written.hooks.SessionStart[0].hooks[0].url).toBe('http://127.0.0.1:4100/hooks');
    expect(
      (await app.inject({ method: 'GET', url: '/api/settings', headers: local })).json(),
    ).toMatchObject({ hooksInstalled: true, hooksOutdated: false });

    expect((await post('uninstall')).json()).toMatchObject({ installed: false });
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual({ theme: 'dark' });
    expect((await post('borrar')).statusCode).toBe(400);
  });
});

describe('presupuesto', () => {
  const usageHook = (session: string, usd: number, ts: string) => ({
    resourceLogs: [
      {
        scopeLogs: [
          {
            logRecords: [
              {
                attributes: [
                  { key: 'event.name', value: { stringValue: 'api_request' } },
                  { key: 'event.timestamp', value: { stringValue: ts } },
                  { key: 'session.id', value: { stringValue: session } },
                  { key: 'model', value: { stringValue: 'claude-opus-5-5' } },
                  { key: 'input_tokens', value: { intValue: '10' } },
                  { key: 'output_tokens', value: { intValue: '10' } },
                  { key: 'cost_usd', value: { doubleValue: usd } },
                ],
              },
            ],
          },
        ],
      },
    ],
  });

  it('guarda los límites, avisa al superarlos y no bloquea nada', async () => {
    const put = await app.inject({
      method: 'PUT',
      url: '/api/settings/budget',
      headers: local,
      payload: { dailyUsd: 5, sessionUsd: 2 },
    });
    expect(put.json()).toEqual({ dailyUsd: 5, sessionUsd: 2 });
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: '/api/settings/budget',
          headers: local,
          payload: { dailyUsd: -1, sessionUsd: null },
        })
      ).statusCode,
    ).toBe(400);

    await app.inject({ method: 'POST', url: '/hooks', headers: auth, payload: hooks.sessionStart });
    const today = new Date(clock).toISOString();
    const send = (session: string, usd: number) =>
      app.inject({
        method: 'POST',
        url: '/v1/logs',
        headers: auth,
        payload: usageHook(session, usd, today),
      });
    expect((await send('ses-1', 1.5)).statusCode).toBe(200);
    let budget = (await app.inject({ method: 'GET', url: '/api/snapshot', headers: local })).json()
      .budget as BudgetStatus;
    expect(budget).toMatchObject({ todayUsd: 1.5, dailyExceeded: false, sessionsOver: [] });

    await send('ses-1', 1);
    await send('ses-2', 3);
    budget = (await app.inject({ method: 'GET', url: '/api/snapshot', headers: local })).json()
      .budget as BudgetStatus;
    expect(budget.dailyExceeded).toBe(true);
    expect(budget.sessionsOver.map((s) => s.id)).toEqual(['ses-2', 'ses-1']);

    // Gasto de ayer no cuenta para hoy.
    await app.inject({
      method: 'POST',
      url: '/v1/logs',
      headers: auth,
      payload: usageHook('ses-3', 50, '2026-12-01T10:00:00.000Z'),
    });
    budget = (await app.inject({ method: 'GET', url: '/api/snapshot', headers: local })).json()
      .budget as BudgetStatus;
    expect(budget.todayUsd).toBeCloseTo(5.5);
  });
});

describe('importación del historial', () => {
  it('convierte un transcript en resúmenes y números, sin texto', () => {
    const events = transcriptToEvents(parseLines(transcript(SESSION)), {
      session: SESSION,
      workspace: 'local',
    });
    expect(events.map((e) => e.kind)).toEqual([
      'session.started',
      'turn.started',
      'tool.finished',
      'tool.finished',
      'usage',
      'usage',
      'session.ended',
    ]);
    expect(JSON.stringify(events)).not.toContain('0xDEADBEEF');
    expect(JSON.stringify(events)).not.toContain('Voy a mirar');
    const tools = events.filter((e) => e.kind === 'tool.finished');
    expect(tools.map((t) => [t.summary, t.status])).toEqual([
      ['Read contracts/Pool.sol', 'ok'],
      ['Bash (pruebas): Ejecutar tests', 'error'],
    ]);
    const [tokens, cost] = events.filter((e) => e.kind === 'usage');
    expect(tokens?.usage).toEqual({ in: 1000, out: 250, cacheRead: 5000, cacheWrite: 0, usd: 0 });
    expect(cost?.usage?.usd).toBe(0.75);
    expect(events.every((e) => e.project === PROJECT && e.source === 'claude-code-import')).toBe(
      true,
    );
  });

  it('importa una vez, no duplica y salta las sesiones que llegan por los hooks', async () => {
    const dir = join(claudeDir, 'projects', '-Users-dev-dex-staking');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${SESSION}.jsonl`), transcript(SESSION));
    writeFileSync(join(dir, `${LIVE_SESSION}.jsonl`), transcript(LIVE_SESSION));
    await app.inject({
      method: 'POST',
      url: '/hooks',
      headers: auth,
      payload: { ...hooks.sessionStart, session_id: LIVE_SESSION },
    });

    const run = () => app.inject({ method: 'POST', url: '/api/history/import', headers: auth });
    expect(
      (await app.inject({ method: 'POST', url: '/api/history/import', headers: local })).statusCode,
    ).toBe(401);
    const first = (await run()).json() as ImportResult;
    expect(first).toEqual({ files: 2, sessions: 1, events: 7, skipped: 1 });
    expect((await run()).json()).toEqual({ files: 2, sessions: 0, events: 0, skipped: 1 });

    const sessions = (
      await app.inject({ method: 'GET', url: '/api/sessions', headers: local })
    ).json().sessions as { id: string; usd: number; tokensIn: number; endedAt: string | null }[];
    const imported = sessions.find((s) => s.id === SESSION);
    expect(imported).toMatchObject({
      usd: 0.75,
      tokensIn: 1000,
      endedAt: '2026-12-10T10:00:11.000Z',
    });
  });
});

describe('ejecutable de Claude Code', () => {
  it('usa el del SDK si no se indica, la ruta dada o el instalado con auto', async () => {
    const { resolveClaudeExecutable } = await import('../src/adapters/claude-code/executable.js');
    expect(resolveClaudeExecutable(undefined)).toBeUndefined();
    expect(resolveClaudeExecutable('/opt/claude')).toBe('/opt/claude');
    const env = { USERPROFILE: join('/u'), PATH: '' };
    const found = resolveClaudeExecutable('auto', env, (p) => p.startsWith(join('/u', '.local')));
    expect(found).toContain(join('/u', '.local', 'bin'));
    expect(resolveClaudeExecutable('auto', env, () => false)).toBeUndefined();
  });
});
