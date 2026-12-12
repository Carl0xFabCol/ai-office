import { useEffect, useState } from 'react';
import { ArrowRight, Plus, Play, Pause, Copy, Plug, Boxes, GitBranch } from 'lucide-react';
import {
  contextFor,
  deliverySchema,
  engines,
  readiness,
  runLabel,
  templates,
  type Delivery,
  type Run,
  type Step,
} from '@ai-office/shared';
import { token } from '../live/control.js';
import { serverHistory } from '../live/history.js';
import type { HistorySession } from '@ai-office/shared';
import { FlowEditor, Graph, statusLabels } from './FlowEditor.js';
import './factory.css';

interface Office {
  root: string;
  keys: string[];
  runs: Run[];
}
async function request<T>(route = '', data?: object): Promise<T> {
  const res = await fetch('/api/factory' + route, {
    headers: {
      authorization: 'Bearer ' + (await token()),
      ...(data ? { 'content-type': 'application/json' } : {}),
    },
    ...(data ? { method: 'POST', body: JSON.stringify(data) } : {}),
  });
  const result = await res.json();
  if (!res.ok) throw new Error(result.error || 'No se pudo completar la acción');
  return result as T;
}
const blank = (): Delivery => ({
  goal: '',
  criteria: '',
  project: '',
  flow: structuredClone(templates[0]!),
});
type Props = { demo: boolean; projects: string[]; openClaude: (path: string) => void };
export function Factory({ demo, projects, openClaude }: Props) {
  const [office, setOffice] = useState<Office>({ root: '', runs: [], keys: [] });
  const [page, show] = useState(demo ? 'new' : sessionStorage.getItem('factory.page') || 'home');
  const [draft, set] = useState(blank);
  const [mode, choose] = useState('create');
  const [url, setUrl] = useState('');
  const [error, warn] = useState('');
  const [busy, wait] = useState(false);
  const [filter, filterBy] = useState('');
  const [tick, refresh] = useState(0);
  useEffect(() => {
    if (demo) return;
    sessionStorage.setItem('factory.page', page);
    let disposed = false;
    let timer: number;
    async function load() {
      try {
        const data = await request<Office>();
        if (!disposed) setOffice(data);
      } catch {
        if (!disposed) warn('No se pudo actualizar la factoría. Comprueba el servicio local.');
      } finally {
        if (!disposed) timer = window.setTimeout(load, 3000);
      }
    }
    void load();
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [demo, tick, page]);
  function go(next: string) {
    show(next);
    warn('');
  }
  async function act(route: string, body: object) {
    if (busy || demo) return;
    wait(true);
    warn('');
    try {
      const result = await request<Run>(route, body);
      if (result.id) {
        setOffice((o) => ({ ...o, runs: [result, ...o.runs.filter((r) => r.id !== result.id)] }));
        go(result.id);
      }
      refresh((t) => t + 1);
    } catch (e) {
      warn((e as Error).message);
    } finally {
      wait(false);
    }
  }
  const run = office.runs.find((r) => r.id === page);
  const paths = [...new Set([...office.runs.map((r) => r.project), ...projects])];
  function start(input = blank()) {
    set(input);
    choose(input.project ? 'open' : 'create');
    setUrl('');
    go('new');
  }
  const list = office.runs.filter((r) => !filter || r.project === filter);
  return (
    <section className="fx">
      <div className="fx-bar fx-nav">
        <button aria-pressed={page === 'home'} onClick={() => go('home')}>
          <Boxes size={16} />
          Entregas
        </button>
        <button aria-pressed={page === 'keys'} onClick={() => go('keys')}>
          <Plug size={16} />
          Conexiones
        </button>
        <span className="spacer" />
        <button className="fx-primary" onClick={() => (page === 'new' ? go('new') : start())}>
          <Plus size={16} />
          Nueva entrega
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {page === 'keys' ? (
        <Connections office={office} act={act} demo={demo} />
      ) : page === 'new' ? (
        <>
          <div className="fx-box">
            <div className="fx-bar">
              <h2>Proyecto y alcance</h2>
              <select
                aria-label="Tipo de proyecto"
                value={mode}
                onChange={(e) => choose(e.target.value)}
              >
                <option value="create">Nueva aplicación · Git</option>
                <option value="open">Abrir carpeta</option>
                <option value="branch">Rama aislada desde HEAD</option>
                <option value="clone">Clonar por HTTPS</option>
              </select>
            </div>
            {mode === 'clone' && (
              <label>
                Repositorio HTTPS
                <input value={url} onChange={(e) => setUrl(e.target.value)} />
              </label>
            )}
            <label>
              {mode === 'branch' ? 'Repositorio de origen' : 'Ruta completa del proyecto'}
              <input
                list="fx-paths"
                placeholder={office.root || 'Carpeta local'}
                value={draft.project}
                onChange={(e) => set({ ...draft, project: e.target.value })}
              />
              <datalist id="fx-paths">
                {paths.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </datalist>
            </label>
            <div className="fx-fields">
              <label>
                ¿Qué quieres construir?
                <textarea
                  rows={3}
                  placeholder="Permitir exportar facturas a CSV"
                  value={draft.goal}
                  onChange={(e) => set({ ...draft, goal: e.target.value })}
                />
              </label>
              <label>
                Criterios de aceptación
                <textarea
                  rows={3}
                  placeholder="Una fila por factura, importes con dos decimales…"
                  value={draft.criteria}
                  onChange={(e) => set({ ...draft, criteria: e.target.value })}
                />
              </label>
            </div>
          </div>
          <FlowEditor flow={draft.flow} set={(flow) => set({ ...draft, flow })} />
          <div className="fx-bar">
            <small>
              {demo
                ? 'Demostración · Solo simulación'
                : 'Se guarda la definición localmente. Podrás avanzar paso a paso o autorizar una ejecución automática.'}
            </small>
            <span className="spacer" />
            <button
              className="fx-primary"
              disabled={busy || demo || !deliverySchema.safeParse(draft).success}
              onClick={() => void act('/create', { mode, url, input: draft })}
            >
              Crear entrega <ArrowRight size={16} />
            </button>
          </div>
        </>
      ) : run ? (
        <Execution
          key={run.id}
          run={run}
          duplicate={() =>
            start({ goal: run.goal, criteria: run.criteria, flow: run.flow, project: run.project })
          }
          busy={busy}
          submit={(op, step, text, session) =>
            void act('/action', { op, step, text, session, id: run.id, revision: run.revision })
          }
          openClaude={() => openClaude(run.project)}
        />
      ) : (
        <>
          <div className="fx-bar">
            <h2>Trabajo por proyecto</h2>
            <select
              aria-label="Filtrar proyectos"
              value={filter}
              onChange={(e) => filterBy(e.target.value)}
            >
              <option value="">Todos los proyectos</option>
              {paths.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </div>
          {!list.length ? (
            <div className="fx-box fx-empty">
              <GitBranch size={36} />
              <h1>De la idea al código</h1>
              <p>
                Elige una carpeta, define qué debe funcionar y decide cómo colaboran los agentes.
              </p>
              <div className="fx-fields">
                {templates.map((t) => (
                  <button
                    key={t.name}
                    onClick={() => start({ ...blank(), project: filter, flow: structuredClone(t) })}
                  >
                    <strong>{t.name}</strong>
                    <small>
                      {t.steps.length} {t.steps.length === 1 ? 'paso' : 'pasos'} ·{' '}
                      {t.steps
                        .slice(0, 3)
                        .map((s) => s.label)
                        .join(' → ')}
                    </small>
                    <ArrowRight size={17} />
                  </button>
                ))}
              </div>
            </div>
          ) : (
            list.map((r) => (
              <button className="fx-card" key={r.id} onClick={() => go(r.id)}>
                <div>
                  <strong>{r.goal}</strong>
                  <small>
                    {r.project} · {r.flow.name} · {new Date(r.created).toLocaleString('es')}
                  </small>
                </div>
                <progress
                  max={r.flow.steps.length}
                  value={Object.values(r.states).filter((a) => a.status === 'done').length}
                />
                <span>{runLabel(r)}</span>
                <ArrowRight size={16} />
              </button>
            ))
          )}
        </>
      )}
    </section>
  );
}

function Connections({
  office,
  act,
  demo,
}: {
  office: Office;
  act: (route: string, data: object) => Promise<void>;
  demo: boolean;
}) {
  const [msg, set] = useState('');
  async function connect(login: boolean) {
    set('Conectando…');
    try {
      const { result } = await request<{ result: string }>('/codex', { login });
      set(result);
    } catch (e) {
      set((e as Error).message);
    }
  }
  return (
    <>
      <div className="fx-box">
        <h2>Codex · Cuenta de ChatGPT</h2>
        <p>
          Usa el cliente Codex instalado. Los turnos con escritura pueden modificar el proyecto.
        </p>
        <div className="fx-bar">
          <button disabled={demo} onClick={() => void connect(false)}>
            Comprobar sesión
          </button>
          <button disabled={demo} onClick={() => void connect(true)}>
            Conectar ChatGPT
          </button>
        </div>
        {msg.startsWith('https://') ? (
          <>
            <p>Abre esta dirección en tu navegador y después comprueba la sesión.</p>
            <input readOnly value={msg} onFocus={(e) => e.target.select()} />
          </>
        ) : (
          msg
        )}
      </div>
      <div className="fx-box">
        <h2>Claude Code · Cuenta personal</h2>
        <p>
          Inicia sesión en Claude Code. En cada paso asistido puedes copiar el contexto y traer la
          respuesta desde tu conversación de Proyectos.
        </p>
      </div>
      <h2>Proveedores de texto · Facturación por API</h2>
      <p>
        Las claves se mantienen en memoria hasta desconectarlas o cerrar el servicio. Solo se envía
        el texto revisado. La clave se valida al ejecutar.
      </p>
      {(['openai', 'anthropic'] as const).map((engine) => (
        <form
          className="fx-box"
          key={engine}
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            void act('/key', { engine, key: new FormData(form).get('key') });
            form.reset();
          }}
        >
          <label>
            {engines[engine]} · {office.keys.includes(engine) ? 'Clave cargada' : 'Sin clave'}
            <input
              required
              type="password"
              autoComplete="off"
              name="key"
              placeholder="Clave de API"
            />
          </label>
          <div className="fx-bar">
            <button disabled={demo}>Usar clave</button>
            <button
              type="button"
              disabled={demo}
              onClick={() => void act('/key', { engine, key: '' })}
            >
              Desconectar
            </button>
          </div>
        </form>
      ))}
    </>
  );
}
type ExecProps = {
  run: Run;
  busy: boolean;
  duplicate: () => void;
  openClaude: () => void;
  submit: (op: string, step?: string, text?: string, session?: string) => void;
};
function Execution(props: ExecProps) {
  const { run, submit, duplicate } = props;
  const [picked, pick] = useState('');
  const [consent, review] = useState(false);
  const s =
    run.flow.steps.find((n) => n.id === picked) ??
    run.flow.steps.find(
      (n) => run.states[n.id]!.status === 'pending' && readiness(run, n) === 'ready',
    ) ??
    run.flow.steps.at(-1)!;
  return (
    <>
      <div className="fx-bar">
        <h1>{run.goal}</h1>
        <span className="pill pill-neutral">{runLabel(run)}</span>
        <span className="spacer" />
        <button onClick={duplicate}>
          <Copy size={15} />
          Duplicar
        </button>
        {!run.cancelled && runLabel(run) !== 'Completada' && (
          <>
            <button
              disabled={props.busy || run.paused}
              onClick={() => (run.automatic ? submit('manual') : review(!consent))}
            >
              {run.automatic ? 'Pasar a manual' : 'Automatizar'}
            </button>
            <button onClick={() => submit(run.paused ? 'resume' : 'pause')}>
              {run.paused ? <Play size={14} /> : <Pause size={14} />}
              {run.paused ? 'Reanudar' : 'Pausar'}
            </button>
            <button
              onClick={() => {
                if (confirm('¿Cancelar esta entrega? Se conservan los cambios locales.'))
                  submit('cancel');
              }}
            >
              Cancelar
            </button>
          </>
        )}
      </div>
      {consent && !run.cancelled && !run.paused && (
        <div className="fx-box">
          <h2>Autorizar esta ejecución</h2>
          <p>
            Se ejecutarán los pasos disponibles con el objetivo, los criterios y las salidas
            completas de sus dependencias. Se compartirán entre los proveedores indicados sin
            revisión intermedia. Las API generan cargos. Los comandos ejecutan código local. Revisa
            las instrucciones y autoriza solo proyectos de confianza.
          </p>
          {run.flow.steps.map((n) => (
            <div key={n.id}>
              <strong>
                {n.label} · {engines[n.engine]} {n.model} {n.write ? ' · Escritura' : ''}
              </strong>
              <small>
                {n.instruction} · Entradas {n.needs.join(', ') || 'del proyecto'}
                {n.repair && ' · Reenviar fallos a ' + n.repair + ' hasta agotar sus intentos'}
              </small>
            </div>
          ))}
          <button
            disabled={props.busy}
            onClick={() => {
              review(false);
              submit('auto');
            }}
          >
            Autorizar hasta la próxima intervención
          </button>
        </div>
      )}
      <small>
        {run.project} · {run.flow.name} · {run.id.slice(0, 8)}
      </small>
      {run.paused && <p>Los pasos iniciados pueden seguir en curso.</p>}
      {run.origin && <GitReview key={run.revision} run={run} />}
      <Graph flow={run.flow} selected={s.id} select={pick} run={run} />
      <div className="fx-split">
        <aside>
          {run.flow.steps.map((n) => (
            <button key={n.id} aria-pressed={n === s} onClick={() => pick(n.id)}>
              {n.label}
              <small>{statusLabels[run.states[n.id]!.status]}</small>
            </button>
          ))}
        </aside>
        <Inspector
          key={s.id + run.states[s.id]!.status + run.states[s.id]!.count}
          {...props}
          s={s}
        />
      </div>
    </>
  );
}
function Inspector({ run, s, submit, busy, openClaude }: ExecProps & { s: Step }) {
  const [session, link] = useState<string>();
  const a = run.states[s.id]!;
  const [prompt, edit] = useState(() => contextFor(run, s));
  const [text, set] = useState('');
  const manual = ['human', 'claude'].includes(s.engine);
  const local = ['diff', 'check'].includes(s.engine);
  const ready = readiness(run, s) === 'ready';
  return (
    <div className="fx-box">
      <h2>
        {s.label} · {engines[s.engine]} {s.model}
      </h2>
      <small>
        {statusLabels[a.status]} · Intento {a.count}/{s.attempts}{' '}
        {a.session && ' · Hilo ' + a.session}
      </small>
      {a.output && <pre>{a.output}</pre>}
      {!run.paused && !run.cancelled && (
        <>
          {a.status === 'pending' &&
            (!ready ? (
              <p>Esperando dependencias.</p>
            ) : (
              <>
                {local ? (
                  <p>
                    {s.engine === 'check'
                      ? 'Se ejecutará código local del proyecto. Confirma solo si confías en él. ' +
                        s.instruction
                      : 'Consultar estado y diferencias de Git'}
                  </p>
                ) : (
                  <label>
                    Contexto · Revisa y elimina cualquier secreto
                    <textarea rows={9} value={prompt} onChange={(e) => edit(e.target.value)} />
                  </label>
                )}
                {s.engine === 'claude' && (
                  <div className="fx-bar">
                    <button onClick={() => void navigator.clipboard.writeText(prompt)}>
                      Copiar contexto
                    </button>
                    <button onClick={openClaude}>Abrir conversaciones</button>
                    <ClaudeHistory
                      project={run.project}
                      receive={(id, response) => {
                        link(id);
                        set(response);
                      }}
                    />
                  </div>
                )}
                {manual && (
                  <label>
                    Resultado para el siguiente paso
                    <textarea
                      value={text}
                      rows={5}
                      onChange={(e) => set(e.target.value)}
                      placeholder="Escribe o pega la respuesta que quieres transferir"
                    />
                  </label>
                )}
                {s.engine === 'codex' && (
                  <p>
                    {s.write
                      ? 'Puede editar archivos y ejecutar comandos en el proyecto.'
                      : 'Solo lectura.'}{' '}
                    {a.session ? 'Se reanudará el hilo anterior.' : ''}
                  </p>
                )}
                {['openai', 'anthropic'].includes(s.engine) && (
                  <p>Esta solicitud usa la clave de pago del proveedor.</p>
                )}
                <div className="fx-bar">
                  <button
                    disabled={busy || (!local && !(manual ? text : prompt).trim())}
                    className="fx-primary"
                    onClick={() => submit('start', s.id, manual ? text : prompt, session)}
                  >
                    {manual ? 'Aprobar y entregar' : local ? 'Ejecutar' : 'Enviar al agente'}
                  </button>
                  {manual && (
                    <button
                      disabled={!text.trim() || busy}
                      onClick={() => submit('reject', s.id, text)}
                    >
                      Rechazar
                    </button>
                  )}
                </div>
              </>
            ))}
          {a.status === 'unknown' && (
            <p>Comprueba el estado del proyecto y del proceso externo antes de repetir.</p>
          )}
          {a.status === 'done' && a.output === undefined && (
            <>
              <label>
                Resultado no conservado tras el reinicio
                <textarea value={text} onChange={(e) => set(e.target.value)} />
              </label>
              <button disabled={!text.trim()} onClick={() => submit('restore', s.id, text)}>
                Reponer resultado
              </button>
            </>
          )}
          {['failed', 'unknown', 'done'].includes(a.status) && a.count < s.attempts && (
            <button
              disabled={busy}
              onClick={() => {
                if (
                  confirm(
                    'Se invalidarán los resultados posteriores que dependan de este paso. ¿Continuar?',
                  )
                )
                  submit('retry', s.id);
              }}
            >
              Preparar nuevo intento
            </button>
          )}
        </>
      )}
    </div>
  );
}

function GitReview({ run }: { run: Run }) {
  const [data, set] = useState<{ head: string; ready: boolean; diff: string; pending?: string }>();
  const [error, warn] = useState('');
  const [busy, wait] = useState(false);
  async function review(merge?: string) {
    wait(true);
    warn('');
    try {
      set(await request('/review', { id: run.id, revision: run.revision, merge }));
    } catch (e) {
      warn((e as Error).message);
    } finally {
      wait(false);
    }
  }
  const origin = run.origin!;
  return (
    <div className="fx-box">
      <div className="fx-bar">
        <h2>
          Rama aislada · {origin.branch} · {origin.base.slice(0, 8)}
        </h2>
        <button disabled={busy} onClick={() => void review()}>
          Revisar commits
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {origin.integrated ? (
        <p>
          Integrada en {origin.branch} · {origin.integrated}
        </p>
      ) : (
        data && (
          <>
            <pre>{data.diff || 'Sin diferencias confirmadas'}</pre>
            {data.pending && (
              <pre>
                Cambios pendientes de commit{'\n'}
                {data.pending}
              </pre>
            )}
            {data.ready ? (
              <button
                disabled={busy}
                onClick={() => {
                  if (
                    confirm(
                      '¿Avanzar ' + origin.branch + ' en ' + origin.path + ' a ' + data.head + '?',
                    )
                  )
                    void review(data.head);
                }}
              >
                Integrar {data.head.slice(0, 8)} en {origin.branch}
              </button>
            ) : (
              <p>
                Para integrar, confirma los cambios en Git y completa el flujo. Ambas carpetas deben
                estar limpias y la rama de origen debe seguir en la revisión inicial.
              </p>
            )}
          </>
        )
      )}
    </div>
  );
}

function ClaudeHistory({
  project,
  receive,
}: {
  project: string;
  receive: (id: string, response: string) => void;
}) {
  const [sessions, list] = useState<HistorySession[]>([]);
  const [notice, report] = useState('');
  async function load() {
    try {
      const items = await serverHistory.sessions(project);
      list(items);
      report(items.length ? '' : 'No hay sesiones en esta carpeta.');
    } catch {
      report('No se pudo acceder al historial local.');
    }
  }
  async function read(id: string) {
    try {
      const page = await serverHistory.conversation(id);
      const msg = page.messages.findLast(
        (m) => m.role === 'assistant' && m.blocks.some((b) => b.kind === 'text'),
      );
      const body = msg?.blocks
        .map((b) => (b.kind === 'text' ? b.text : ''))
        .join('\n')
        .trim();
      if (!body) {
        report('Esta sesión no tiene respuestas de texto recientes.');
        return;
      }
      receive(id, body);
      report('Respuesta cargada. Revísala antes de aprobar.');
    } catch {
      report('No se pudo leer la conversación.');
    }
  }
  return (
    <>
      <button onClick={() => void load()}>Buscar sesiones del proyecto</button>
      {sessions.length > 0 && (
        <select
          aria-label="Importar respuesta de Claude"
          value=""
          onChange={(e) => void read(e.target.value)}
        >
          <option value="" disabled>
            Traer la última respuesta de…
          </option>
          {sessions.map((item) => (
            <option key={item.id} value={item.id}>
              {item.title} · {item.id.slice(0, 8)}
            </option>
          ))}
        </select>
      )}
      <small role="status">{notice}</small>
    </>
  );
}
