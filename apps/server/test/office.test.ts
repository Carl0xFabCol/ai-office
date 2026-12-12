import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { DEFAULT_ROLES, type PhaseView, type Role } from '@ai-office/shared';
import { markdownToRole, roleToMarkdown } from '../src/adapters/claude-code/agent-files.js';
import { buildApp } from '../src/app.js';
import { openDb, type OpenedDb } from '../src/db/client.js';
import { hooks } from './fixtures/hooks.js';

const TOKEN = 'a'.repeat(64);
const auth = { authorization: `Bearer ${TOKEN}`, host: '127.0.0.1:4100' };
const local = { host: '127.0.0.1:4100' };
const PROJECT = hooks.sessionStart.cwd;

let opened: OpenedDb;
let app: FastifyInstance;
let clock: number;

beforeEach(async () => {
  opened = openDb(':memory:');
  clock = Date.parse('2026-12-12T15:00:00.000Z');
  // Cada lectura del reloj avanza un milisegundo para que el orden de los eventos sea estable.
  app = buildApp({ db: opened.db, token: TOKEN, now: () => new Date(clock++) });
  await app.ready();
});
afterEach(async () => {
  await app.close();
  opened.close();
});

const api = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) =>
  app.inject({ method, url, headers: local, ...(payload ? { payload } : {}) });
const postHook = (body: object) =>
  app.inject({ method: 'POST', url: '/hooks', headers: auth, payload: body });
const phasesOf = async (project = PROJECT) =>
  (await api('GET', `/api/phases?project=${encodeURIComponent(project)}`)).json()
    .phases as PhaseView[];

const newRole = {
  id: 'disenador',
  name: 'Diseñador',
  description: 'Diseña la interfaz',
  tools: ['Read', 'Write'],
  model: null,
  instructions: 'Cuida la accesibilidad.',
};

describe('roles', () => {
  it('crea los siete roles por defecto', async () => {
    const roles = (await api('GET', '/api/roles')).json().roles as Role[];
    expect(roles.map((r) => r.id)).toEqual(DEFAULT_ROLES.map((r) => r.id));
  });

  it('añade, edita y elimina', async () => {
    expect((await api('POST', '/api/roles', newRole)).statusCode).toBe(201);
    expect((await api('POST', '/api/roles', newRole)).statusCode).toBe(409);
    const edited = await api('PUT', '/api/roles/disenador', { ...newRole, name: 'UX' });
    expect(edited.json().role).toMatchObject({ id: 'disenador', name: 'UX', position: 7 });
    expect((await api('DELETE', '/api/roles/disenador')).statusCode).toBe(200);
    expect((await api('DELETE', '/api/roles/disenador')).statusCode).toBe(404);
  });

  it('valida los datos', async () => {
    expect((await api('POST', '/api/roles', { ...newRole, id: '../etc' })).statusCode).toBe(400);
    expect((await api('PUT', '/api/roles/qa', { name: '' })).statusCode).toBe(400);
    expect((await api('PUT', '/api/roles/nada', newRole)).statusCode).toBe(404);
  });
});

describe('archivos de agente', () => {
  it('el formato se lee igual que se escribe', () => {
    for (const role of DEFAULT_ROLES) expect(markdownToRole(roleToMarkdown(role))).toEqual(role);
    expect(roleToMarkdown(DEFAULT_ROLES[2]!)).toMatch(
      /^---\nname: dev-contratos\ndescription: .+\ntools: Read, Grep, Glob, Write, Edit, Bash\nmodel: sonnet\n---\n/,
    );
    expect(markdownToRole('sin frontmatter')).toBeNull();
  });

  it('escribe, compara, importa y borra en .claude/agents del proyecto', async () => {
    const project = mkdtempSync(join(tmpdir(), 'aio-proj-'));
    const status = async () =>
      Object.fromEntries(
        (await api('GET', `/api/roles/files?project=${encodeURIComponent(project)}`))
          .json()
          .files.map((f: { id: string; state: string }) => [f.id, f.state]),
      );
    expect((await status()).qa).toBe('missing');

    const written = (await api('POST', '/api/roles/files', { project })).json().written;
    expect(written).toHaveLength(7);
    const qaFile = join(project, '.claude', 'agents', 'qa.md');
    expect(readFileSync(qaFile, 'utf8')).toContain('name: qa');
    expect((await status()).qa).toBe('same');

    // Alguien edita el archivo a mano: se detecta y se puede importar.
    writeFileSync(qaFile, readFileSync(qaFile, 'utf8').replace('Eres QA.', 'Eres QA estricto.'));
    expect((await status()).qa).toBe('different');
    const imported = await api('POST', '/api/roles/qa/import', { project });
    expect(imported.json().role.instructions).toContain('Eres QA estricto.');
    expect((await status()).qa).toBe('same');

    const removed = await api('DELETE', `/api/roles/qa?project=${encodeURIComponent(project)}`);
    expect(removed.json()).toMatchObject({ deleted: 'qa', fileRemoved: true });
    expect(existsSync(qaFile)).toBe(false);
  });

  it('rechaza proyectos que no son carpetas absolutas', async () => {
    expect((await api('POST', '/api/roles/files', { project: 'relativo' })).statusCode).toBe(400);
    expect(
      (await api('POST', '/api/roles/files', { project: join(tmpdir(), 'no-existe-aio') }))
        .statusCode,
    ).toBe(400);
  });
});

describe('rol en SessionStart', () => {
  it('sin --agent ni pipeline no añade contexto', async () => {
    const res = await postHook(hooks.sessionStart);
    expect(res.json()).toEqual({});
  });

  it('con --agent inyecta el rol y lo propaga a los eventos de la sesión', async () => {
    const res = await postHook({ ...hooks.sessionStart, agent_type: 'dev-contratos' });
    const output = res.json().hookSpecificOutput;
    expect(output.hookEventName).toBe('SessionStart');
    expect(output.additionalContext).toContain('Dev de smart contracts');

    await postHook(hooks.preEdit);
    await postHook(hooks.subagentStart);
    await postHook({ ...hooks.subagentStart, agent_id: 'agent-qa', agent_type: 'qa' });
    const events = (await api('GET', '/api/events')).json().events as {
      kind: string;
      agentId: string | null;
      agentRole: string | null;
    }[];
    const roleOf = (kind: string, agentId: string | null) =>
      events.find((e) => e.kind === kind && e.agentId === agentId)?.agentRole;
    expect(roleOf('session.started', null)).toBe('dev-contratos');
    expect(roleOf('tool.started', null)).toBe('dev-contratos');
    // Un subagente que no es un rol hereda el de la sesión; uno que sí lo es, el suyo.
    expect(roleOf('agent.started', 'agent-abc')).toBe('dev-contratos');
    expect(roleOf('agent.started', 'agent-qa')).toBe('qa');
  });

  it('en un proyecto con pipeline la sesión coordina y recibe la fase actual', async () => {
    await api('POST', '/api/phases/default', { project: PROJECT });
    const res = await postHook(hooks.sessionStart);
    const context = res.json().hookSpecificOutput.additionalContext as string;
    expect(context).toContain('Coordinador');
    expect(context).toContain('Fase actual del proyecto: Descubrimiento');
    expect(context).toContain('Tareas completadas (Sin tareas todavía)');
  });
});

describe('pipeline', () => {
  it('crea la plantilla una sola vez y activa la primera fase', async () => {
    await api('POST', '/api/phases/default', { project: PROJECT });
    await api('POST', '/api/phases/default', { project: PROJECT });
    const phases = await phasesOf();
    expect(phases).toHaveLength(5);
    expect(phases.map((p) => p.status)).toEqual([
      'active',
      'pending',
      'pending',
      'pending',
      'pending',
    ]);
  });

  it('avisa cuando solo falta la aprobación y avanza al aprobar', async () => {
    await api('POST', '/api/phases/default', { project: PROJECT });
    await postHook(hooks.sessionStart);
    await postHook(hooks.taskCreated);
    expect((await phasesOf())[0]?.progress[0]).toMatchObject({ met: false, detail: '0 de 1' });

    await postHook(hooks.taskCompleted);
    const [first] = await phasesOf();
    expect(first).toMatchObject({ status: 'active', awaitingApproval: true });

    const events = (await api('GET', '/api/events')).json().events as {
      kind: string;
      source: string;
      summary: string;
    }[];
    const notices = events.filter((e) => e.source === 'pipeline');
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({
      kind: 'approval.requested',
      summary: 'Fase Descubrimiento lista: falta tu aprobación',
    });

    // Un segundo evento no repite el aviso.
    await postHook(hooks.taskCompleted);
    const again = (await api('GET', '/api/events')).json().events as { source: string }[];
    expect(again.filter((e) => e.source === 'pipeline')).toHaveLength(1);

    await api('POST', `/api/phases/${first!.id}/approve`);
    const after = await phasesOf();
    expect(after.map((p) => p.status)).toEqual(['done', 'active', 'pending', 'pending', 'pending']);
  });

  it('cierra sola una fase sin aprobación cuando las pruebas pasan', async () => {
    const created = await api('POST', '/api/phases', {
      project: PROJECT,
      name: 'Pruebas',
      goal: 'Que todo pase',
      conditions: [{ type: 'tests-pass' }],
    });
    expect(created.statusCode).toBe(201);
    await postHook(hooks.bashFailure);
    expect((await phasesOf())[0]?.status).toBe('active');
    await postHook({
      ...hooks.postWrite,
      tool_name: 'Bash',
      tool_input: { command: 'forge test', description: 'Ejecutar tests' },
    });
    expect((await phasesOf())[0]?.status).toBe('done');
  });

  it('edita, reactiva y elimina fases', async () => {
    await api('POST', '/api/phases/default', { project: PROJECT });
    const phases = await phasesOf();
    const third = phases[2]!;
    const put = await api('PUT', `/api/phases/${third.id}`, {
      name: 'Construcción',
      goal: 'Construir',
      conditions: [{ type: 'approval' }],
    });
    expect(put.json().phase.name).toBe('Construcción');
    await api('POST', `/api/phases/${third.id}/activate`);
    expect((await phasesOf()).map((p) => p.status)).toEqual([
      'done',
      'done',
      'active',
      'pending',
      'pending',
    ]);
    await api('DELETE', `/api/phases/${third.id}`);
    expect((await phasesOf()).map((p) => p.status)).toEqual(['done', 'done', 'active', 'pending']);
    expect((await api('POST', '/api/phases', { project: PROJECT, name: '' })).statusCode).toBe(400);
  });
});

describe('snapshot', () => {
  it('incluye roles, fases y tareas con su agente', async () => {
    await api('POST', '/api/phases/default', { project: PROJECT });
    await postHook(hooks.sessionStart);
    await postHook(hooks.taskCreated);
    const snapshot = (await api('GET', '/api/snapshot')).json();
    expect(snapshot.roles).toHaveLength(7);
    expect(snapshot.phases).toHaveLength(5);
    expect(snapshot.tasks).toEqual([
      expect.objectContaining({
        subject: 'Corregir claimRewards',
        status: 'open',
        role: 'coordinador',
        project: PROJECT,
      }),
    ]);
  });
});
