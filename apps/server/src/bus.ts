import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  board,
  handoffSchema,
  type BoardTask,
  type Consult,
  type Handoff,
  type Role,
} from '@ai-office/shared';
import { BUS_NAME, type McpServer } from './adapters/acp.js';

/**
 * Bus de colaboración: un servidor MCP local (mcp/bus.mjs) que cada agente de la Factoría
 * recibe montado. Cada paso en marcha tiene un permiso propio que caduca al terminar, así que
 * un agente solo puede consultar mientras trabaja y nunca en nombre de otro paso.
 */

/** Consultas por intento de paso: evita bucles y gasto sin control. */
export const MAX_CONSULTS = 5;
const question = z.string().trim().min(1).max(8000);

export interface BusScope {
  /** Rol del paso que pregunta, si lo tiene. */
  from: string | null;
  label: string;
  goal: string;
  signal: AbortSignal;
  onConsult: (consult: Consult) => void;
  /** Quién figura en el tablero: el rol o, sin rol, el nombre del paso. */
  owner: string;
  onHandoff: (handoff: Handoff) => void;
  /** Tablero de la entrega; `changed` guarda y avisa a la interfaz. */
  tasks: () => BoardTask[];
  changed: () => void;
}

export interface BusDeps {
  roles: () => Role[];
  /** Ejecuta la consulta con el agente del rol, en solo lectura y sin bus (sin recursión). */
  consult: (role: Role, prompt: string, signal: AbortSignal) => Promise<string>;
}

interface Entry extends BusScope {
  count: number;
  busy: boolean;
}

const here = dirname(fileURLToPath(import.meta.url));
/** En desarrollo, `apps/server/mcp`; empaquetado, `dist/mcp` junto a `main.js`. */
export const busScript = () =>
  [join(here, '..', 'mcp', 'bus.mjs'), join(here, 'mcp', 'bus.mjs')].find((f) => existsSync(f)) ??
  join(here, '..', 'mcp', 'bus.mjs');

export function consultPrompt(scope: Pick<BusScope, 'from' | 'label' | 'goal'>, text: string) {
  return [
    `Otro agente del equipo (${scope.from ? 'rol ' + scope.from : 'sin rol'}) trabaja en el paso «${scope.label}» de una entrega con este objetivo:`,
    scope.goal,
    'Te consulta lo siguiente:',
    text,
    'Responde de forma concreta y breve. Puedes leer los archivos del proyecto, pero no modificarlos.',
  ].join('\n\n');
}

export function describeRoles(roles: Role[]) {
  return roles
    .map((r) => `- ${r.id} · ${r.name}: ${r.description}${r.agent ? '' : ' (sin agente asignado)'}`)
    .join('\n');
}

export function createBus(app: FastifyInstance, deps: BusDeps) {
  const scopes = new Map<string, Entry>();

  async function call(entry: Entry, name: string, args: unknown) {
    if (name === 'list_roles') return describeRoles(deps.roles()) || 'No hay roles definidos.';
    if (name === 'handoff') {
      const parsed = handoffSchema.safeParse(args);
      if (!parsed.success)
        throw new Error('Traspaso no válido: ' + (parsed.error.issues[0]?.message ?? ''));
      entry.onHandoff(parsed.data);
      return 'Traspaso registrado. Los pasos siguientes lo recibirán en lugar de tu último mensaje.';
    }
    if (name === 'list_tasks') return board.list(entry.tasks());
    if (name === 'add_task' || name === 'claim_task' || name === 'complete_task') {
      const parsed = z
        .object({
          title: z.string().trim().min(1).max(300).optional(),
          id: z.coerce.number().int().positive().optional(),
          note: z.string().max(300).optional(),
        })
        .safeParse(args);
      if (!parsed.success) throw new Error('Datos de la tarea no válidos.');
      const { title, id, note } = parsed.data;
      const tasks = entry.tasks();
      let task: BoardTask;
      if (name === 'add_task') {
        if (!title) throw new Error('Indica el título de la tarea.');
        task = board.add(tasks, title);
      } else {
        if (!id) throw new Error('Indica el número de la tarea.');
        task =
          name === 'claim_task'
            ? board.claim(tasks, id, entry.owner)
            : board.complete(tasks, id, entry.owner, note);
      }
      entry.changed();
      return board.list([task]);
    }
    if (name !== 'ask_role') throw new Error('Herramienta desconocida.');
    const parsed = z.object({ role: z.string(), question }).safeParse(args);
    if (!parsed.success) throw new Error('Indica el rol y una pregunta de hasta 8000 caracteres.');
    const role = deps.roles().find((r) => r.id === parsed.data.role.trim());
    if (!role) throw new Error('Ese rol no existe. Usa list_roles para ver los disponibles.');
    if (!role.agent) throw new Error('El rol ' + role.name + ' no tiene agente asignado.');
    if (entry.count >= MAX_CONSULTS)
      throw new Error(`Ya hiciste ${MAX_CONSULTS} consultas en este paso. Sigue con lo que sabes.`);
    if (entry.busy) throw new Error('Espera la respuesta de la consulta anterior.');
    entry.count++;
    entry.busy = true;
    const at = new Date().toISOString();
    try {
      const answer = await deps.consult(
        role,
        consultPrompt(entry, parsed.data.question),
        entry.signal,
      );
      entry.onConsult({ role: role.id, at, ok: true, chars: answer.length });
      return answer;
    } catch (err) {
      entry.onConsult({ role: role.id, at, ok: false, chars: 0 });
      throw new Error('La consulta a ' + role.name + ' falló: ' + (err as Error).message, {
        cause: err,
      });
    } finally {
      entry.busy = false;
    }
  }

  app.post('/api/bus', async (req, reply) => {
    const auth = req.headers.authorization ?? '';
    const entry = auth.startsWith('Bearer ') ? scopes.get(auth.slice(7)) : undefined;
    if (!entry || entry.signal.aborted)
      return reply.code(401).send({ error: 'Este paso ya no está en marcha.' });
    const body = z
      .object({ name: z.string().max(60), arguments: z.unknown().optional() })
      .safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'Llamada no válida.' });
    try {
      return { text: await call(entry, body.data.name, body.data.arguments) };
    } catch (err) {
      return { text: (err as Error).message, error: true };
    }
  });

  return {
    /** Abre un permiso para el paso y devuelve el servidor MCP que se monta en su agente. */
    issue(scope: BusScope): { mcp: McpServer; revoke: () => void } {
      const token = randomBytes(32).toString('hex');
      scopes.set(token, { ...scope, count: 0, busy: false });
      const address = app.server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      return {
        mcp: {
          name: BUS_NAME,
          command: process.execPath,
          args: [busScript()],
          env: {
            AI_OFFICE_BUS_URL: `http://127.0.0.1:${port}/api/bus`,
            AI_OFFICE_BUS_TOKEN: token,
          },
        },
        revoke: () => scopes.delete(token),
      };
    },
  };
}
