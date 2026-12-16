#!/usr/bin/env node
// Servidor MCP de AI Office por stdio. Cada sesión de agente lanzada por la Factoría lo recibe
// montado. No guarda estado ni claves: reenvía cada llamada al servicio local con el permiso
// de un solo paso (AI_OFFICE_BUS_TOKEN), que caduca al terminar el paso.
import { createInterface } from 'node:readline';

const url = process.env.AI_OFFICE_BUS_URL;
const token = process.env.AI_OFFICE_BUS_TOKEN;
const VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];

const tools = [
  {
    name: 'list_roles',
    description:
      'Lista los roles del equipo de AI Office (id, nombre, para qué sirven y si tienen agente). Úsala antes de ask_role para elegir a quién preguntar.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'ask_role',
    description:
      'Consulta a otro rol del equipo a mitad de tarea y espera su respuesta. El rol consultado puede leer el proyecto pero no modificarlo. Haz preguntas concretas e incluye el contexto que necesite: no ve tu conversación.',
    inputSchema: {
      type: 'object',
      properties: {
        role: { type: 'string', description: 'Id del rol, por ejemplo arquitecto o qa.' },
        question: { type: 'string', description: 'Pregunta con el contexto necesario.' },
      },
      required: ['role', 'question'],
      additionalProperties: false,
    },
  },
  {
    name: 'handoff',
    description:
      'Deja el traspaso de tu paso antes de terminar: resumen de lo hecho, archivos tocados, pruebas y preguntas abiertas. Los pasos siguientes lo reciben en lugar de tu último mensaje.',
    inputSchema: {
      type: 'object',
      properties: {
        summary: { type: 'string', description: 'Qué hiciste y en qué estado queda.' },
        files: {
          type: 'array',
          items: { type: 'string' },
          description: 'Archivos creados o modificados.',
        },
        tests: {
          type: 'array',
          items: { type: 'string' },
          description: 'Pruebas hechas o pendientes.',
        },
        questions: {
          type: 'array',
          items: { type: 'string' },
          description: 'Dudas para el siguiente paso.',
        },
      },
      required: ['summary'],
      additionalProperties: false,
    },
  },
  {
    name: 'list_tasks',
    description: 'Muestra el tablero de tareas de la entrega, compartido por todos los agentes.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'add_task',
    description: 'Añade una tarea al tablero para que la recoja otro agente o tú mismo.',
    inputSchema: {
      type: 'object',
      properties: { title: { type: 'string', description: 'Tarea concreta, en una línea.' } },
      required: ['title'],
      additionalProperties: false,
    },
  },
  {
    name: 'claim_task',
    description: 'Toma una tarea libre del tablero para que nadie más la haga.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'number', description: 'Número de la tarea.' } },
      required: ['id'],
      additionalProperties: false,
    },
  },
  {
    name: 'complete_task',
    description: 'Marca como hecha una tarea del tablero, con una nota breve opcional.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'number', description: 'Número de la tarea.' },
        note: { type: 'string', description: 'Resultado en una línea.' },
      },
      required: ['id'],
      additionalProperties: false,
    },
  },
];

const send = (message) =>
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');

async function call(name, args) {
  if (!url || !token) return { text: 'AI Office no está disponible en esta sesión.', error: true };
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify({ name, arguments: args ?? {} }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) return { text: data.error ?? 'AI Office rechazó la llamada.', error: true };
    return { text: String(data.text ?? ''), error: Boolean(data.error) };
  } catch {
    return { text: 'No se pudo contactar con AI Office.', error: true };
  }
}

createInterface({ input: process.stdin }).on('line', async (line) => {
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return;
  }
  const { id, method, params } = msg;
  if (id === undefined || !method) return;
  if (method === 'initialize') {
    const wanted = params?.protocolVersion;
    send({
      id,
      result: {
        protocolVersion: VERSIONS.includes(wanted) ? wanted : VERSIONS[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'ai-office', version: '0.2.0' },
      },
    });
  } else if (method === 'ping') send({ id, result: {} });
  else if (method === 'tools/list') send({ id, result: { tools } });
  else if (method === 'tools/call') {
    const result = await call(params?.name, params?.arguments);
    send({ id, result: { content: [{ type: 'text', text: result.text }], isError: result.error } });
  } else send({ id, error: { code: -32601, message: 'Método no disponible' } });
});
