import { randomUUID } from 'node:crypto';
import { registerArt } from './art.js';
import { mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { join, dirname, basename, isAbsolute } from 'node:path';
import { eq } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import {
  createRun,
  apiEngines,
  isApiEngine,
  missingKey,
  canWrite,
  isAcpEngine,
  step,
  engines,
  deliverySchema,
  storedDeliverySchema,
  summarizeRun,
  missingOutputs,
  readiness,
  settle,
  contextFor,
  resetFrom,
  repairFailure,
  type Step,
  type Run,
} from '@ai-office/shared';
import { factoryRuns } from '../db/schema.js';
import type { Db } from '../db/client.js';
import { execute, local, type Keys } from '../adapters/factory.js';
import { codex } from '../adapters/codex.js';
import type { StartTelemetry } from '../adapters/telemetry.js';
import type { SecretStore } from '../secrets.js';
import { getRole } from '../roles.js';
import { listAgents } from '../agents.js';
import { listRoles } from '../roles.js';
import { createBus } from '../bus.js';
import { geminiBus } from '../adapters/acp.js';
import {
  discardTree,
  integrate,
  isRepository,
  openTree,
  treePath,
  type Tree,
} from '../isolation.js';

const BUS_PLACEHOLDER = { name: '', command: '', args: [], env: {} };

const action = z.object({
  id: z.uuid(),
  revision: z.number().int(),
  op: z.enum([
    'auto',
    'manual',
    'pause',
    'resume',
    'cancel',
    'start',
    'reject',
    'retry',
    'restore',
  ]),
  step: z.string().optional(),
  session: z.uuid().optional(),
  text: z.string().max(200000).default(''),
});
type Guard = (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
export function registerFactory(
  app: FastifyInstance,
  db: Db,
  workspace: string,
  home: string,
  guard: Guard,
  root: () => string,
  telemetry: StartTelemetry,
  secrets: SecretStore,
) {
  const auth = { onRequest: guard };
  const keys: Keys = {};
  for (const name of secrets.names()) {
    const value = secrets.get(name);
    if (value && isApiEngine(name)) keys[name] = value;
  }
  const runs = new Map<string, Run>();
  const controllers = new Map<string, AbortController>();
  const folder = join(home, 'deliveries');
  const document = (id: string) => join(folder, z.uuid().parse(id) + '.json');
  const save = (run: Run) => {
    run.revision++;
    const { id, created, paused, cancelled, revision, states } = run;
    const state = { id, created, paused, cancelled, revision, states, origin: run.origin };
    const value = JSON.stringify(state, (key, v) =>
      // Resultados y traspasos solo en memoria: nunca en SQLite.
      key === 'output' || key === 'handoff' ? undefined : v,
    );
    const updatedAt = new Date().toISOString();
    db.insert(factoryRuns)
      .values({ workspaceId: workspace, id: run.id, state: value, updatedAt })
      .onConflictDoUpdate({
        target: [factoryRuns.workspaceId, factoryRuns.id],
        set: { state: value, updatedAt },
      })
      .run();
    runs.set(run.id, run);
  };
  for (const row of db
    .select()
    .from(factoryRuns)
    .where(eq(factoryRuns.workspaceId, workspace))
    .all()) {
    try {
      const input = storedDeliverySchema.parse(JSON.parse(readFileSync(document(row.id), 'utf8')));
      const run: Run = { ...JSON.parse(row.state), ...input };
      runs.set(run.id, run);
      for (const a of Object.values(run.states))
        if (a.status === 'running') {
          a.status = 'unknown';
          run.paused = true;
        }
    } catch {
      app.log.warn('No se pudo recuperar una entrega. Revisa los documentos locales.');
    }
  }
  let closing = false;
  const shutdown = new AbortController();
  const art = registerArt(app, db, workspace, home, auth, keys, runs, shutdown.signal, telemetry);
  app.addHook('onClose', async () => {
    closing = true;
    shutdown.abort();
    for (const c of controllers.values()) c.abort();
  });
  app.get<{ Querystring: { view?: string; run?: string } }>(
    '/api/factory',
    auth,
    async (req, reply) => {
      reply.header('Cache-Control', 'no-store');
      const { view, run } = req.query;
      const ordered = [...runs.values()].sort((a, b) => b.created.localeCompare(a.created));
      return {
        root: root(),
        keys: Object.keys(keys),
        stored: secrets.persistent,
        ...(view === 'summary'
          ? { runs: ordered.map(summarizeRun), selected: run ? (runs.get(run) ?? null) : null }
          : { runs: ordered }),
        imageTarget: art.target(),
      };
    },
  );
  app.get('/api/factory/key', auth, async (_, reply) => {
    reply.header('Cache-Control', 'no-store');
    return { keys: Object.keys(keys), stored: secrets.persistent };
  });
  app.post('/api/factory/key', auth, async (req, reply) => {
    const parsed = z
      .object({
        engine: z.enum(apiEngines),
        key: z
          .string()
          .trim()
          .max(4096)
          .regex(/^[!-~]*$/),
      })
      .safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Perfil no válido' });
    const { engine, key } = parsed.data;
    if (key) keys[engine] = key;
    else delete keys[engine];
    let stored = secrets.persistent;
    try {
      if (key) secrets.set(engine, key);
      else secrets.delete(engine);
    } catch {
      // Sin llavero disponible, la clave sigue en memoria hasta cerrar el servicio.
      stored = false;
    }
    return { ok: true, keys: Object.keys(keys), stored };
  });
  app.post('/api/factory/codex', auth, async (req, reply) => {
    const login = z.object({ login: z.boolean() }).parse(req.body).login;
    try {
      return {
        result: await codex(
          AbortSignal.any([shutdown.signal, AbortSignal.timeout(login ? 180000 : 12000)]),
          undefined,
          login,
        ),
      };
    } catch (err) {
      return reply.code(400).send({ error: (err as Error).message });
    }
  });
  app.post('/api/factory/create', auth, async (req, reply) => {
    const parse = z
      .object({
        input: deliverySchema,
        mode: z.enum(['open', 'create', 'branch', 'clone']),
        url: z.string().default(''),
        art: z.boolean().default(false),
      })
      .safeParse(req.body);
    if (!parse.success) return reply.code(400).send({ error: parse.error.issues[0]?.message });
    const { input, mode, url } = parse.data;
    let origin: Run['origin'];
    const id = randomUUID();
    if (!isAbsolute(input.project))
      return reply.code(400).send({ error: 'Usa la ruta completa de la carpeta.' });
    try {
      const git = (cwd: string, ...args: string[]) =>
        local('git', args, cwd, AbortSignal.timeout(120000));
      if (mode === 'create') {
        mkdirSync(input.project);
        await git(input.project, 'init');
      } else if (mode === 'clone') {
        const remote = new URL(url);
        if (
          remote.protocol !== 'https:' ||
          remote.username ||
          remote.password ||
          remote.search ||
          remote.hash
        )
          throw new Error();
        await git(dirname(input.project), 'clone', '--', remote.href, input.project);
      } else if (mode === 'branch') {
        const repo = realpathSync(input.project);
        origin = {
          path: repo,
          branch: await git(repo, 'symbolic-ref', '--short', 'HEAD'),
          base: await git(repo, 'rev-parse', 'HEAD'),
        };
        const target = join(dirname(repo), basename(repo) + '-' + id.slice(0, 8));
        await git(repo, 'worktree', 'add', '-b', 'delivery/' + id.slice(0, 8), target, origin.base);
        input.project = target;
      }
      if (!statSync(input.project).isDirectory()) throw new Error();
      input.project = realpathSync(input.project);
      mkdirSync(folder, { recursive: true });
      writeFileSync(document(id), JSON.stringify(input, null, 2), { flag: 'wx', mode: 0o600 });
      const run = createRun(input, id);
      if (origin) run.origin = origin;
      save(run);
      if (parse.data.art) {
        try {
          art.enable(run);
        } catch {
          app.log.warn('No se pudo activar la imagen de progreso.');
        }
      }
      return run;
    } catch {
      return reply.code(400).send({
        error:
          'No se pudo preparar la entrega. Comprueba carpeta, permisos, Git y revisión de origen. Se conservan los archivos creados.',
      });
    }
  });

  const merging = new Set<string>();
  app.post('/api/factory/review', auth, async (req, reply) => {
    const parsed = z
      .object({
        id: z.uuid(),
        revision: z.number().int(),
        merge: z
          .string()
          .regex(/^[a-f0-9]{40,64}$/)
          .optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Revisión no válida' });
    const { id, revision, merge } = parsed.data;
    const run = runs.get(id);
    if (!run || !run.origin || run.revision !== revision || merging.has(id))
      return reply.code(409).send({ error: 'Actualiza la entrega antes de revisar.' });
    const { origin, project } = run;
    const git = (path: string, ...args: string[]) =>
      local('git', args, path, AbortSignal.timeout(30000));
    if (merge) merging.add(id);
    try {
      const head = await git(project, 'rev-parse', 'HEAD');
      const pending = await git(project, 'status', '--porcelain');
      const clean = !pending && !(await git(origin.path, 'status', '--porcelain'));
      const ready =
        clean &&
        head !== origin.base &&
        !origin.integrated &&
        !run.paused &&
        !run.cancelled &&
        Object.values(run.states).every((a) => a.status === 'done' || a.status === 'skipped') &&
        (await git(origin.path, 'symbolic-ref', '--short', 'HEAD')) === origin.branch &&
        (await git(origin.path, 'rev-parse', 'HEAD')) === origin.base &&
        (await git(project, 'merge-base', origin.base, head)) === origin.base;
      if (merge) {
        if (!ready || head !== merge || run.revision !== revision)
          return reply
            .code(409)
            .send({ error: 'La rama o la entrega han cambiado. Revisa de nuevo.' });
        await git(origin.path, 'merge', '--ff-only', head);
        origin.integrated = head;
        save(run);
        return { head, ready: false, diff: 'Integración completada' };
      }
      const diff = await git(
        project,
        'diff',
        '--no-ext-diff',
        '--no-textconv',
        origin.base,
        head,
        '--',
      );
      return { head, ready, diff, pending };
    } catch {
      return reply.code(409).send({
        error: 'Git no pudo completar la operación. Revisa el historial y los cambios locales.',
      });
    } finally {
      if (merge) merging.delete(id);
    }
  });
  /**
   * Un paso de rol se ejecuta con el agente asignado al rol en ese momento: su ejecutor y su
   * modelo, y las instrucciones del rol delante del texto del paso.
   */
  function resolve(s: Step): { step: Step; preamble: string } | { error: string } {
    if (s.engine !== 'role') return { step: s, preamble: '' };
    const role = s.role ? getRole(db, workspace, s.role) : undefined;
    if (!role) return { error: 'El rol de ' + s.label + ' ya no existe. Edita el flujo.' };
    const agent = listAgents(db, workspace).find((a) => a.id === role.agent);
    if (!agent) return { error: 'Asigna un agente al rol ' + role.name + ' en Roles.' };
    if (s.write && !canWrite(agent.engine))
      return {
        error:
          'El agente ' +
          agent.name +
          ' no puede editar archivos. Elige otro para ' +
          role.name +
          '.',
      };
    const instructions = role.instructions.trim();
    return {
      step: { ...s, engine: agent.engine, model: agent.model },
      preamble: instructions ? '# Rol: ' + role.name + '\n\n' + instructions + '\n\n---\n\n' : '',
    };
  }
  const bus = createBus(app, {
    roles: () => listRoles(db, workspace),
    consult: (role, prompt, signal) => {
      const resolved = resolve({
        ...step('consulta', 'Consulta a ' + role.name, 'role'),
        role: role.id,
      });
      if ('error' in resolved) return Promise.reject(new Error(resolved.error));
      const s = { ...resolved.step, write: false };
      if (missingKey(s.engine, Object.keys(keys)))
        return Promise.reject(new Error('falta la clave de ' + engines[s.engine] + '.'));
      const trace = telemetry({ project: root(), provider: s.engine, model: s.model });
      return execute({
        step: s,
        cwd: consultCwd.get(signal) ?? root(),
        prompt: resolved.preamble + prompt,
        keys,
        signal: AbortSignal.any([signal, AbortSignal.timeout(300000)]),
        onUsage: trace.onUsage,
        onThread: () => {},
      }).then(
        (answer) => {
          trace.finish(true);
          return answer;
        },
        (err: unknown) => {
          trace.finish(false);
          throw err;
        },
      );
    },
  });
  /** Carpeta del proyecto de cada paso con bus abierto, por la señal de ese paso. */
  const consultCwd = new WeakMap<AbortSignal, string>();
  const BUS_HINT =
    '\n\n---\nHerramientas del servidor ai-office: ask_role consulta a otro rol del equipo (list_roles muestra quién hay); list_tasks, add_task, claim_task y complete_task gestionan el tablero de tareas compartido; antes de terminar, usa handoff para dejar el traspaso (resumen, archivos, pruebas y preguntas abiertas) al siguiente paso.';
  /** Pasos en marcha que escriben en su propia copia aislada. */
  const isolatedRunning = new Set<string>();
  /**
   * Un agente que escribe trabaja en una copia aislada cuando el flujo admite pasos en paralelo
   * y la carpeta es un repositorio de Git: así dos agentes pueden escribir a la vez.
   */
  const isolates = (run: Run, s: Step) =>
    s.write &&
    (s.engine === 'codex' || isAcpEngine(s.engine)) &&
    run.flow.parallel > 1 &&
    isRepository(run.project);
  type Use = 'read' | 'write' | 'isolated' | 'check';
  const use = (isolated: boolean, n: Step): Use =>
    isolated ? 'isolated' : n.write ? 'write' : n.engine === 'check' ? 'check' : 'read';
  const clash = (a: Use, b: Use) =>
    a === 'write' ||
    b === 'write' ||
    (a === 'check' && b !== 'read') ||
    (b === 'check' && a !== 'read');
  /** `s` es el paso ya resuelto (en los pasos de rol, con el ejecutor del agente). */
  function occupied(run: Run, s: Step) {
    for (const id of merging) {
      const item = runs.get(id);
      if (item?.origin?.path === run.project || item?.project === run.project) return true;
    }
    const mine = use(isolates(run, s), s);
    for (const other of runs.values())
      if (
        other.project.toLowerCase() === run.project.toLowerCase() &&
        other.flow.steps.some(
          (n) =>
            other.states[n.id]!.status === 'running' &&
            clash(mine, use(isolatedRunning.has(other.id + n.id), n)),
        )
      )
        return true;
    return false;
  }
  function launch(run: Run, original: Step, s: Step, prompt: string) {
    const id = run.id;
    const a = run.states[original.id]!;
    a.status = 'running';
    save(run);
    const controller = new AbortController();
    controllers.set(id + s.id, controller);
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(s.timeout * 1000)]);
    const isolate = isolates(run, s);
    if (isolate) isolatedRunning.add(id + s.id);
    let tree: Tree | undefined;
    // Los agentes con herramientas (Codex y ACP) reciben el bus; las API solo devuelven texto.
    const agentic =
      s.engine === 'codex' ||
      (isAcpEngine(s.engine) &&
        (s.engine !== 'gemini-cli' ||
          geminiBus({ engine: s.engine, mcp: BUS_PLACEHOLDER, cwd: run.project })));
    consultCwd.set(signal, run.project);
    const channel = agentic
      ? bus.issue({
          from: original.engine === 'role' ? (original.role ?? null) : null,
          label: original.label,
          goal: run.goal,
          signal,
          onConsult: (consult) => {
            if (closing || run.cancelled) return;
            (a.consults ??= []).push(consult);
            save(run);
          },
          owner: original.engine === 'role' && original.role ? original.role : original.label,
          onHandoff: (handoff) => {
            if (closing || run.cancelled) return;
            a.handoff = handoff;
            save(run);
          },
          tasks: () => (run.board ??= []),
          changed: () => save(run),
        })
      : null;
    const text = channel ? prompt + BUS_HINT : prompt;
    const trace = ['check', 'diff'].includes(s.engine)
      ? null
      : telemetry({ project: run.project, provider: s.engine, model: s.model });
    const finish = (ok: boolean, output: string) => {
      channel?.revoke();
      isolatedRunning.delete(id + s.id);
      // Un intento fallido o cancelado no toca la carpeta del proyecto.
      if (tree && !ok) void discardTree(tree);
      trace?.finish(ok && !run.cancelled);
      controllers.delete(id + s.id);
      if (closing || run.cancelled) return;
      a.status = ok ? 'done' : 'failed';
      a.output = output;
      a.finished = new Date().toISOString();
      if (!ok && !signal.aborted && s.engine === 'check') repairFailure(run, original);
      settle(run);
      save(run);
      schedule(run);
    };
    void (async () => {
      let cwd = run.project;
      if (isolate) {
        tree = await openTree(run.project, treePath(home, id, s.id), signal).catch((err: Error) => {
          throw new Error('No se pudo crear la copia aislada: ' + err.message.split('\n')[0], {
            cause: err,
          });
        });
        cwd = tree.path;
        consultCwd.set(signal, cwd);
      }
      const result = await execute({
        step: s,
        cwd,
        prompt: text,
        keys,
        signal,
        resume: a.session,
        mcp: channel?.mcp,
        ...(trace ? { onUsage: trace.onUsage } : {}),
        onThread: (thread) => {
          if (!closing && !run.cancelled) {
            a.session = thread;
            save(run);
          }
        },
      });
      if (!tree || closing || run.cancelled) return result;
      const note = await integrate(tree, signal).catch((err: unknown) => {
        tree = undefined; // Se conserva la copia para revisar el conflicto.
        throw err;
      });
      tree = undefined;
      return result + '\n\n' + note;
    })().then(
      (result) => finish(true, result),
      (err) =>
        finish(
          false,
          signal.aborted ? 'Tiempo agotado. Verifica los cambios.' : (err as Error).message,
        ),
    );
  }
  // Explicit one-run consent. Never persist authorization across restarts.
  function schedule(run: Run) {
    if (!run.automatic || run.paused || run.cancelled || closing) return;
    for (const s of run.flow.steps) {
      const a = run.states[s.id]!;
      if (
        a.status !== 'pending' ||
        readiness(run, s) !== 'ready' ||
        ['human', 'claude'].includes(s.engine)
      )
        continue;
      const resolved = resolve(s);
      if ('error' in resolved || occupied(run, resolved.step)) continue;
      if (
        Object.values(run.states).filter((x) => x.status === 'running').length >= run.flow.parallel
      )
        break;
      if (s.engine !== 'check' && s.engine !== 'diff' && missingOutputs(run, s).length) continue;
      if (missingKey(resolved.step.engine, Object.keys(keys))) continue;
      a.count++;
      a.started = new Date().toISOString();
      launch(run, s, resolved.step, resolved.preamble + contextFor(run, s));
    }
    if (!Object.values(run.states).some((a) => a.status === 'running')) run.automatic = false;
  }
  app.post('/api/factory/action', auth, async (req, reply) => {
    const conflict = (error: string) => reply.code(409).send({ error });
    const parsed = action.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Acción no válida' });
    const { id, revision, op, step, text } = parsed.data;
    const run = runs.get(id);
    if (!run || merging.has(id) || run.cancelled || revision !== run.revision)
      return conflict('La ejecución cambió. Actualiza la vista.');
    const active = run.flow.steps.filter((s) => run.states[s.id]!.status === 'running');
    if (op === 'auto' || op === 'manual') {
      run.automatic = op === 'auto';
      run.paused = false;
    } else if (op === 'cancel') {
      run.cancelled = true;
      run.automatic = false;
      for (const s of active) {
        controllers.get(id + s.id)?.abort();
        run.states[s.id]!.status = 'unknown';
      }
    } else if (op === 'pause' || op === 'resume') {
      run.paused = op === 'pause';
      run.automatic = false;
    } else {
      const s = run.flow.steps.find((n) => n.id === step);
      if (!s || run.paused) return conflict('Paso no disponible');
      const a = run.states[s.id]!;
      if (op === 'restore') {
        if (!['done', 'failed'].includes(a.status) || a.output !== undefined || !text.trim())
          return conflict('Este resultado no se puede reponer');
        a.output = text;
      } else if (op === 'retry') {
        if (
          active.length ||
          !['done', 'failed', 'unknown'].includes(a.status) ||
          a.count >= s.attempts
        )
          return conflict('No quedan intentos o hay procesos activos');
        resetFrom(run, s.id);
      } else {
        if (
          a.status !== 'pending' ||
          readiness(run, s) !== 'ready' ||
          active.length >= run.flow.parallel
        )
          return conflict('Revisa dependencias y concurrencia');
        const manual = s.engine === 'human' || s.engine === 'claude';
        const resolved = resolve(s);
        if ('error' in resolved) return conflict(resolved.error);
        if (missingKey(resolved.step.engine, Object.keys(keys)))
          return conflict('Conecta ' + engines[resolved.step.engine] + ' en Ajustes → Conexiones.');
        if ((op === 'reject' && !manual) || (!text.trim() && !['check', 'diff'].includes(s.engine)))
          return conflict('Falta el contenido del paso');
        if (occupied(run, resolved.step))
          return conflict('Hay otro proceso en esta carpeta. Espera o crea una rama aislada.');
        a.count++;
        a.started = new Date().toISOString();
        if (manual) {
          if (s.engine === 'claude' && parsed.data.session) a.session = parsed.data.session;
          a.status = op === 'reject' ? 'failed' : 'done';
          a.output = text;
          a.finished = a.started;
        } else {
          launch(run, s, resolved.step, resolved.preamble + text);
          return run;
        }
      }
    }
    settle(run);
    save(run);
    schedule(run);
    return run;
  });
}
