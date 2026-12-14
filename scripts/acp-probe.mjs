#!/usr/bin/env node
// Sonda de la fase 0: arranca un agente ACP, negocia `initialize` y, si se pide,
// abre una sesión y envía un turno. Sin dependencias: JSON-RPC por stdio, una línea por mensaje.
//
//   node scripts/acp-probe.mjs <comando> [args...]            solo initialize
//   ACP_PROMPT="di hola" node scripts/acp-probe.mjs <comando>  initialize + session/new + prompt
//
// No imprime el texto de la respuesta del agente: solo tipos de evento, longitudes y consumo.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { tmpdir } from 'node:os';

const [command, ...args] = process.argv.slice(2);
if (!command) {
  console.error('Uso: node scripts/acp-probe.mjs <comando> [args...]');
  process.exit(2);
}
const prompt = process.env.ACP_PROMPT;
const cwd = process.env.ACP_CWD || tmpdir();
const timeoutMs = Number(process.env.ACP_TIMEOUT_MS || 60000);

const child = spawn(command, args, {
  cwd,
  stdio: ['pipe', 'pipe', 'pipe'],
  windowsHide: true,
  // Solo los .cmd/.bat de npm necesitan cmd.exe en Windows.
  shell: process.platform === 'win32' && /\.(cmd|bat)$/i.test(command),
});
let stderr = '';
child.stderr.on('data', (d) => (stderr = (stderr + d).slice(-4000)));

let nextId = 0;
const pending = new Map();
const updates = {};
function request(method, params) {
  const id = nextId++;
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}
createInterface({ input: child.stdout }).on('line', (line) => {
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return;
  }
  if (msg.id !== undefined && pending.has(msg.id) && !msg.method) {
    const p = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) p.reject(Object.assign(new Error(msg.error.message), { data: msg.error }));
    else p.resolve(msg.result);
    return;
  }
  if (msg.method === 'session/update') {
    const kind = msg.params?.update?.sessionUpdate ?? 'desconocido';
    updates[kind] = (updates[kind] ?? 0) + 1;
    return;
  }
  // Peticiones del agente al cliente: denegar permisos y no exponer archivos ni terminal.
  if (msg.method && msg.id !== undefined) {
    const result =
      msg.method === 'session/request_permission'
        ? { outcome: { outcome: 'cancelled' } }
        : undefined;
    child.stdin.write(
      JSON.stringify(
        result
          ? { jsonrpc: '2.0', id: msg.id, result }
          : { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'No admitido' } },
      ) + '\n',
    );
  }
});

const timer = setTimeout(() => finish({ error: 'Tiempo agotado' }), timeoutMs);
function finish(report) {
  clearTimeout(timer);
  console.log(JSON.stringify({ command: [command, ...args].join(' '), ...report }, null, 2));
  child.kill();
  process.exit(report.error ? 1 : 0);
}
child.on('error', (e) => finish({ error: 'No se pudo arrancar: ' + e.message }));
child.on('exit', (code) => {
  if (pending.size)
    finish({ error: 'El agente terminó con código ' + code, stderr: stderr.slice(-800) });
});

try {
  const started = Date.now();
  const init = await request('initialize', {
    protocolVersion: 1,
    clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
    clientInfo: { name: 'ai-office-probe', version: '0.0.0' },
  });
  const report = {
    initializeMs: Date.now() - started,
    protocolVersion: init.protocolVersion,
    agentInfo: init.agentInfo,
    agentCapabilities: init.agentCapabilities,
    authMethods: (init.authMethods ?? []).map((m) => ({ id: m.id, name: m.name })),
  };
  if (prompt) {
    try {
      const session = await request('session/new', { cwd, mcpServers: [] });
      report.session = {
        ok: true,
        models: session.models?.availableModels?.map((m) => m.modelId),
        modes: session.modes?.availableModes?.map((m) => m.id),
      };
      const turn = await request('session/prompt', {
        sessionId: session.sessionId,
        prompt: [{ type: 'text', text: prompt }],
      });
      report.turn = { stopReason: turn.stopReason, usage: turn.usage, updates };
    } catch (e) {
      report.session = { ok: false, error: e.message, code: e.data?.code };
    }
  }
  finish(report);
} catch (e) {
  finish({ error: e.message, stderr: stderr.slice(-800) });
}
