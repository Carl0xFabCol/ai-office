import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { ConversationPage, HistoryProject, HistorySession } from '@ai-office/shared';
import {
  buildConversation,
  cleanUserText,
  listProjects,
  listProjectSessions,
} from '../src/adapters/claude-code/history.js';
import { buildApp } from '../src/app.js';
import { openDb, type OpenedDb } from '../src/db/client.js';

const SESSION = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

let base: string;
let claudeDir: string;
let root: string;
let project: string;

const line = (entry: object) => JSON.stringify(entry);

function transcript(cwd: string): string {
  const common = { cwd, sessionId: SESSION, isSidechain: false, gitBranch: 'main' };
  return [
    line({ type: 'mode', mode: 'normal', sessionId: SESSION }),
    line({
      ...common,
      type: 'user',
      uuid: 'u1',
      timestamp: '2026-12-12T10:00:00.000Z',
      message: {
        role: 'user',
        content: '<system-reminder>contexto</system-reminder>Arregla el login',
      },
    }),
    line({
      ...common,
      type: 'user',
      uuid: 'meta',
      isMeta: true,
      timestamp: '2026-12-12T10:00:00.500Z',
      message: { role: 'user', content: 'nota interna' },
    }),
    line({
      ...common,
      type: 'assistant',
      uuid: 'a1',
      timestamp: '2026-12-12T10:00:01.000Z',
      message: {
        id: 'msg_1',
        model: 'claude-test',
        role: 'assistant',
        content: [{ type: 'text', text: 'Miro el archivo.' }],
        usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100 },
      },
    }),
    line({
      ...common,
      type: 'assistant',
      uuid: 'a2',
      timestamp: '2026-12-12T10:00:01.500Z',
      message: {
        id: 'msg_1',
        model: 'claude-test',
        role: 'assistant',
        content: [
          { type: 'tool_use', id: 'tool_1', name: 'Read', input: { file_path: '/src/login.ts' } },
        ],
        usage: { input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 100 },
      },
    }),
    line({
      ...common,
      type: 'user',
      uuid: 'u2',
      timestamp: '2026-12-12T10:00:02.000Z',
      message: {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'tool_1', content: 'export function login() {}' },
        ],
      },
    }),
    line({
      ...common,
      type: 'assistant',
      uuid: 'side',
      isSidechain: true,
      timestamp: '2026-12-12T10:00:02.500Z',
      message: {
        id: 'msg_side',
        role: 'assistant',
        content: [{ type: 'text', text: 'subagente' }],
      },
    }),
    line({
      ...common,
      type: 'assistant',
      uuid: 'a3',
      timestamp: '2026-12-12T10:00:03.000Z',
      message: {
        id: 'msg_2',
        model: 'claude-test',
        role: 'assistant',
        content: [{ type: 'text', text: 'Listo.' }],
        usage: { input_tokens: 1, output_tokens: 2 },
      },
    }),
    line({ type: 'ai-title', aiTitle: 'Arreglo del login', sessionId: SESSION }),
    line({ type: 'cost-state', totalCostUSD: 0.25, sessionId: SESSION }),
    '{"type":"user", "a medio escribir',
  ].join('\n');
}

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'ai-office-history-'));
  claudeDir = join(base, '.claude');
  root = join(base, 'proyectos');
  project = join(root, 'tienda');
  mkdirSync(project, { recursive: true });
  mkdirSync(join(project, '.git'));
  mkdirSync(join(root, 'vacio'));
  mkdirSync(join(root, '.oculta'));
  const dir = join(claudeDir, 'projects', 'codificada');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${SESSION}.jsonl`), transcript(project));
  // Otra sesión, de una carpeta fuera de la raíz.
  writeFileSync(
    join(dir, `${OTHER}.jsonl`),
    line({
      type: 'user',
      uuid: 'x',
      cwd: join(base, 'fuera'),
      timestamp: '2026-12-11T10:00:00.000Z',
      message: { role: 'user', content: 'hola' },
    }),
  );
  utimesSync(
    join(dir, `${SESSION}.jsonl`),
    new Date('2026-12-12T10:00:03Z'),
    new Date('2026-12-12T10:00:03Z'),
  );
  utimesSync(
    join(dir, `${OTHER}.jsonl`),
    new Date('2026-12-11T10:00:00Z'),
    new Date('2026-12-11T10:00:00Z'),
  );
  mkdirSync(join(claudeDir, 'sessions'));
  writeFileSync(
    join(claudeDir, 'sessions', '1.json'),
    JSON.stringify({ pid: process.pid, sessionId: SESSION, status: 'busy' }),
  );
});

describe('cleanUserText', () => {
  it('quita recordatorios y deja lo que escribió la persona', () => {
    expect(cleanUserText('<system-reminder>x</system-reminder>\nHola')).toBe('Hola');
    expect(cleanUserText('<system-reminder>x</system-reminder>')).toBeNull();
    expect(
      cleanUserText('<command-name>/review</command-name><command-args>42</command-args>'),
    ).toBe('/review 42');
    expect(cleanUserText('<local-command-stdout>salida</local-command-stdout>')).toBeNull();
  });

  it('muestra el mensaje de la persona dentro de un reenvío', () => {
    const relay =
      '<wake reason="mention"><message from="human" id="m1">quiero el modo oscuro</message></wake>';
    expect(cleanUserText(relay)).toBe('quiero el modo oscuro');
    expect(cleanUserText('<relay from="c"><note>Haz la fase 3</note></relay>')).toBe(
      'Haz la fase 3',
    );
  });
});

describe('buildConversation', () => {
  it('une los trozos de una respuesta y cuelga el resultado de su herramienta', () => {
    const entries = transcript('/p')
      .split('\n')
      .flatMap((l) => {
        try {
          return [JSON.parse(l) as Record<string, unknown>];
        } catch {
          return [];
        }
      });
    const messages = buildConversation(entries);
    expect(messages.map((m) => m.role)).toEqual(['user', 'assistant', 'assistant']);
    expect(messages[0]?.blocks).toEqual([{ kind: 'text', text: 'Arregla el login' }]);
    const [text, tool] = messages[1]?.blocks ?? [];
    expect(text).toEqual({ kind: 'text', text: 'Miro el archivo.' });
    expect(tool).toMatchObject({
      kind: 'tool',
      tool: { name: 'Read', label: '/src/login.ts', result: 'export function login() {}' },
    });
  });
});

describe('listProjects', () => {
  it('une el historial con las carpetas de la raíz', () => {
    const projects = listProjects({ claudeDir, projectsRoot: root });
    expect(projects.map((p) => p.name)).toEqual(['tienda', 'fuera', 'vacio']);
    expect(projects[0]).toMatchObject({ sessions: 1, open: 1, inRoot: true, git: true });
    expect(projects[1]).toMatchObject({ sessions: 1, inRoot: false, exists: false });
    expect(projects[2]).toMatchObject({ sessions: 0, lastActivity: null });
  });

  it('resume cada sesión sin guardar su texto', () => {
    const [session] = listProjectSessions({ claudeDir, projectsRoot: root }, project);
    expect(session).toMatchObject({
      id: SESSION,
      title: 'Arreglo del login',
      firstPrompt: 'Arregla el login',
      model: 'claude-test',
      messages: 3,
      tokensIn: 11,
      tokensOut: 22,
      cacheRead: 100,
      usd: 0.25,
      open: 'busy',
      gitBranch: 'main',
    });
  });
});

describe('rutas del historial', () => {
  const local = { host: '127.0.0.1:4100' };
  let opened: OpenedDb;
  let app: FastifyInstance;

  beforeEach(async () => {
    opened = openDb(':memory:');
    app = buildApp({ db: opened.db, token: 'a'.repeat(64), claudeDir, projectsRoot: root });
    await app.ready();
  });
  afterEach(async () => {
    await app.close();
    opened.close();
  });

  const get = (url: string) => app.inject({ method: 'GET', url, headers: local });

  it('lista proyectos y sesiones', async () => {
    const projects = (await get('/api/projects')).json().projects as HistoryProject[];
    expect(projects[0]?.path).toBe(project);
    const sessions = (
      await get(`/api/projects/sessions?path=${encodeURIComponent(project)}`)
    ).json().sessions as HistorySession[];
    expect(sessions.map((s) => s.id)).toEqual([SESSION]);
    expect((await get('/api/projects/sessions?path=relativa')).statusCode).toBe(400);
  });

  it('devuelve la conversación por páginas, la última por defecto', async () => {
    const last = (
      await get(`/api/sessions/${SESSION}/messages?limit=2`)
    ).json() as ConversationPage;
    expect(last).toMatchObject({ total: 3, offset: 1 });
    expect(last.messages).toHaveLength(2);
    expect(last.session.title).toBe('Arreglo del login');
    const first = (await get(`/api/sessions/${SESSION}/messages?offset=0&limit=1`)).json();
    expect(first.messages[0].role).toBe('user');
    expect((await get('/api/sessions/no-es-un-id/messages')).statusCode).toBe(404);
    expect((await get(`/api/sessions/${SESSION.replace('1', '3')}/messages`)).statusCode).toBe(404);
  });

  it('cambia la carpeta raíz solo a una carpeta que existe', async () => {
    expect((await get('/api/preferences')).json()).toEqual({ projectsRoot: root });
    const put = (projectsRoot: string) =>
      app.inject({
        method: 'PUT',
        url: '/api/preferences',
        headers: local,
        payload: { projectsRoot },
      });
    expect((await put(join(base, 'no-existe'))).statusCode).toBe(400);
    expect((await put('relativa')).statusCode).toBe(400);
    expect((await put(project)).json()).toEqual({ projectsRoot: project });
    const projects = (await get('/api/projects')).json().projects as HistoryProject[];
    expect(projects.find((p) => p.name === 'vacio')).toBeUndefined();
  });

  it('rechaza peticiones que no van dirigidas a localhost', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/projects',
      headers: { host: 'evil.example' },
    });
    expect(response.statusCode).toBe(403);
  });
});
