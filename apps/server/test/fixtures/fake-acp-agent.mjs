// Agente ACP falso para las pruebas: pide permisos, emite texto y consumo.
import { createInterface } from 'node:readline';
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
const waiting = new Map();
let n = 1000;
let authed = 'no';
let mounted = '';
const ask = (method, params) =>
  new Promise((ok) => {
    const id = n++;
    waiting.set(id, ok);
    send({ id, method, params });
  });
const update = (sessionId, u) =>
  send({ method: 'session/update', params: { sessionId, update: u } });
const text = (sessionId, t) =>
  update(sessionId, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: t } });
const options = [
  { optionId: 'si', kind: 'allow_once', name: 'Sí' },
  { optionId: 'no', kind: 'reject_once', name: 'No' },
];
createInterface({ input: process.stdin }).on('line', async (line) => {
  const m = JSON.parse(line);
  if (m.id !== undefined && !m.method) return waiting.get(m.id)?.(m.result);
  if (m.method === 'initialize')
    return send({
      id: m.id,
      result: {
        protocolVersion: 1,
        agentCapabilities: { loadSession: true },
        authMethods: [{ id: 'clave', name: 'Clave' }],
      },
    });
  if (m.method === 'authenticate') {
    authed = m.params.methodId;
    return send({ id: m.id, result: {} });
  }
  if (m.method === 'session/new') {
    mounted = (m.params.mcpServers ?? []).map((s) => s.name + ':' + s.env.length).join(',');
    return send({
      id: m.id,
      result: { sessionId: 'nueva', models: { currentModelId: 'modelo-falso' } },
    });
  }
  if (m.method === 'session/load') {
    text(m.params.sessionId, 'historial anterior');
    return send({ id: m.id, result: {} });
  }
  if (m.method === 'session/prompt') {
    const sid = m.params.sessionId;
    const prompt = m.params.prompt[0].text;
    if (prompt === 'espera') return; // nunca responde: prueba de cancelación
    text(sid, 'Voy a revisar. ');
    const decisions = [];
    for (const kind of ['read', 'edit', 'execute']) {
      update(sid, { sessionUpdate: 'tool_call', toolCallId: kind, title: kind, kind });
      const r = await ask('session/request_permission', {
        sessionId: sid,
        toolCall: { toolCallId: kind, kind },
        options,
      });
      decisions.push(kind + '=' + (r.outcome.optionId ?? r.outcome.outcome));
    }
    const fsReply = await new Promise((ok) => {
      const id = n++;
      waiting.set(id, ok);
      send({ id, method: 'fs/read_text_file', params: { sessionId: sid, path: 'x' } });
    });
    text(
      sid,
      'Resultado: ' +
        decisions.join(',') +
        ' auth=' +
        authed +
        ' fs=' +
        (fsReply === undefined ? 'denegado' : 'ok') +
        ' env=' +
        (process.env.ANTHROPIC_AUTH_TOKEN ? 'or' : '') +
        (process.env.OTRA_API_KEY ? ' fuga' : '') +
        (mounted ? ' mcp=' + mounted : ''),
    );
    update(sid, {
      sessionUpdate: 'usage_update',
      used: 10,
      size: 100,
      cost: { amount: 0.5, currency: 'USD' },
    });
    return send({
      id: m.id,
      result: {
        stopReason: 'end_turn',
        usage: { inputTokens: 7, outputTokens: 3, cachedReadTokens: 2, totalTokens: 12 },
      },
    });
  }
});
