import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { createInterface } from 'node:readline';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_ROLES, type BoardTask, type Role } from '@ai-office/shared';
import { MAX_CONSULTS, busScript, createBus } from '../src/bus.js';

const roles: Role[] = DEFAULT_ROLES.map((r, position) => ({
  ...r,
  agent: r.id === 'devops' ? null : 'agente',
  position,
  updatedAt: '',
}));
let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

function setup(consult = vi.fn(async () => 'Respuesta del rol')) {
  app = Fastify();
  const bus = createBus(app, { roles: () => roles, consult });
  const controller = new AbortController();
  const onConsult = vi.fn();
  const onHandoff = vi.fn();
  const changed = vi.fn();
  const tasks: BoardTask[] = [];
  const scope = {
    from: 'dev-dapp',
    label: 'Interfaz',
    goal: 'Objetivo de la entrega',
    signal: controller.signal,
    onConsult,
    owner: 'dev-dapp',
    onHandoff,
    tasks: () => tasks,
    changed,
  };
  const channel = bus.issue(scope);
  const other = bus.issue({ ...scope, owner: 'qa' }).mcp.env.AI_OFFICE_BUS_TOKEN!;
  const token = channel.mcp.env.AI_OFFICE_BUS_TOKEN!;
  const call = async (name: string, args: object = {}, auth = token) =>
    (
      await app!.inject({
        method: 'POST',
        url: '/api/bus',
        headers: { authorization: 'Bearer ' + auth },
        payload: { name, arguments: args },
      })
    ).json<{ text?: string; error?: boolean | string }>();
  return { call, consult, onConsult, onHandoff, changed, tasks, other, channel, controller };
}

describe('Bus de colaboración', () => {
  it('lista los roles y consulta a otro rol con su agente sin guardar el texto', async () => {
    const { call, consult, onConsult } = setup();
    expect((await call('list_roles')).text).toContain('qa · QA');
    expect((await call('list_roles')).text).toContain('devops · DevOps');
    const answer = await call('ask_role', { role: 'qa', question: '¿Qué pruebas faltan?' });
    expect(answer).toEqual({ text: 'Respuesta del rol' });
    const [role, prompt] = consult.mock.calls[0]! as unknown as [Role, string];
    expect(role.id).toBe('qa');
    expect(prompt).toContain('Objetivo de la entrega');
    expect(prompt).toContain('¿Qué pruebas faltan?');
    expect(prompt).toContain('rol dev-dapp');
    expect(onConsult).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'qa', ok: true, chars: 17 }),
    );
    expect(JSON.stringify(onConsult.mock.calls)).not.toContain('pruebas faltan');
  });
  it('rechaza roles sin agente, roles desconocidos y el exceso de consultas', async () => {
    const { call, consult } = setup();
    expect(await call('ask_role', { role: 'devops', question: 'x' })).toMatchObject({
      error: true,
    });
    expect((await call('ask_role', { role: 'nadie', question: 'x' })).text).toContain('list_roles');
    expect((await call('ask_role', { role: 'qa' })).error).toBe(true);
    expect((await call('borrar')).error).toBe(true);
    for (let i = 0; i < MAX_CONSULTS; i++) await call('ask_role', { role: 'qa', question: 'x' });
    expect((await call('ask_role', { role: 'qa', question: 'x' })).text).toContain(
      String(MAX_CONSULTS),
    );
    expect(consult).toHaveBeenCalledTimes(MAX_CONSULTS);
  });
  it('registra el traspaso validado y reparte tareas en el tablero', async () => {
    const { call, onHandoff, changed, tasks, other } = setup();
    expect((await call('handoff', { files: ['a.ts'] })).error).toBe(true);
    const handoff = {
      summary: 'Hecho el formulario',
      files: ['src/form.tsx'],
      tests: ['pnpm test'],
    };
    expect((await call('handoff', handoff)).text).toContain('Traspaso registrado');
    expect(onHandoff).toHaveBeenCalledWith({ ...handoff, questions: [] });
    expect((await call('list_tasks')).text).toBe('El tablero está vacío.');
    expect((await call('add_task', { title: 'Escribir pruebas' })).text).toContain('#1 [libre]');
    await call('add_task', { title: 'Revisar estilos' });
    expect((await call('claim_task', { id: 1 })).text).toContain(
      'en curso] Escribir pruebas · dev-dapp',
    );
    // Otro agente no puede quitarle la tarea ni cerrarla.
    expect((await call('claim_task', { id: 1 }, other)).text).toContain('ya la tiene dev-dapp');
    expect((await call('complete_task', { id: 1 }, other)).error).toBe(true);
    expect((await call('complete_task', { id: 2, note: 'Sin cambios' }, other)).text).toContain(
      'hecha] Revisar estilos · qa · Sin cambios',
    );
    expect((await call('complete_task', { id: 9 })).error).toBe(true);
    expect(tasks.map((t) => t.status)).toEqual(['claimed', 'done']);
    expect(changed).toHaveBeenCalledTimes(4);
  });
  it('registra las consultas fallidas y caduca al terminar el paso', async () => {
    const { call, onConsult, channel, controller } = setup(
      vi.fn(async () => {
        throw new Error('sin clave');
      }),
    );
    expect((await call('ask_role', { role: 'qa', question: 'x' })).text).toContain('sin clave');
    expect(onConsult).toHaveBeenCalledWith(expect.objectContaining({ ok: false, chars: 0 }));
    expect((await call('list_roles', {}, 'otro')).error).toBeTruthy();
    controller.abort();
    expect((await call('list_roles')).error).toBeTruthy();
    channel.revoke();
    expect((await call('list_roles')).error).toBeTruthy();
  });
  it('el servidor MCP por stdio expone las herramientas y reenvía las llamadas', async () => {
    const seen: string[] = [];
    const server = createServer((req, res) => {
      let body = '';
      req.on('data', (d: Buffer) => (body += d));
      req.on('end', () => {
        seen.push(req.headers.authorization + ' ' + body);
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ text: 'respuesta' }));
      });
    });
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
    const { port } = server.address() as { port: number };
    const child = spawn(process.execPath, [busScript()], {
      env: { AI_OFFICE_BUS_URL: `http://127.0.0.1:${port}/api/bus`, AI_OFFICE_BUS_TOKEN: 'tk' },
      stdio: ['pipe', 'pipe', 'inherit'],
    });
    const replies = new Map<number, (m: Record<string, unknown>) => void>();
    createInterface({ input: child.stdout }).on('line', (line) => {
      const m = JSON.parse(line) as { id: number; result: Record<string, unknown> };
      replies.get(m.id)?.(m.result ?? m);
    });
    let id = 0;
    const rpc = (method: string, params: object = {}) =>
      new Promise<Record<string, unknown>>((ok) => {
        replies.set(++id, ok);
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
      });
    try {
      const init = await rpc('initialize', { protocolVersion: '2025-06-18' });
      expect(init.protocolVersion).toBe('2025-06-18');
      const { tools } = (await rpc('tools/list')) as { tools: { name: string }[] };
      expect(tools.map((t) => t.name)).toEqual([
        'list_roles',
        'ask_role',
        'handoff',
        'list_tasks',
        'add_task',
        'claim_task',
        'complete_task',
      ]);
      const result = await rpc('tools/call', {
        name: 'ask_role',
        arguments: { role: 'qa', question: 'hola' },
      });
      expect(result).toEqual({ content: [{ type: 'text', text: 'respuesta' }], isError: false });
      expect(seen).toEqual([
        'Bearer tk {"name":"ask_role","arguments":{"role":"qa","question":"hola"}}',
      ]);
    } finally {
      child.kill();
      server.close();
    }
  });
});
