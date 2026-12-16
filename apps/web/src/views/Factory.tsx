import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { DeliveryArt } from './ProjectArt.js';
import { ArrowRight, Plus, Play, Pause, Copy, Boxes, GitBranch } from 'lucide-react';
import {
  contextFor,
  isAcpEngine,
  isApiEngine,
  missingKey,
  deliverySchema,
  engines,
  missingOutputs,
  readiness,
  renderHandoff,
  runLabel,
  summarizeRun,
  templates,
  type Delivery,
  type Run,
  type Step,
  type Role,
} from '@ai-office/shared';
import { filterRuns, request, statusLabels, type Office } from '../live/factory.js';
import { usePolling } from '../live/usePolling.js';
import { serverHistory } from '../live/history.js';
import type { HistorySession } from '@ai-office/shared';
import './factory.css';

const FlowEditor = lazy(() => import('./FlowEditor.js').then((m) => ({ default: m.FlowEditor })));
const Graph = lazy(() => import('./FlowEditor.js').then((m) => ({ default: m.Graph })));

const blank = (): Delivery => ({
  goal: '',
  criteria: '',
  project: '',
  flow: structuredClone(templates[0]!),
});
type Props = {
  demo: boolean;
  projects: string[];
  roles: Role[];
  openClaude: (path: string) => void;
};
/** Nombre del ejecutor de un paso; en los pasos de rol, el rol. */
const executor = (s: Step) => (s.engine === 'role' ? 'Rol ' + (s.role ?? '') : engines[s.engine]);
export function Factory({ demo, projects, roles, openClaude }: Props) {
  const [page, show] = useState(() => {
    if (demo) return 'new';
    const saved = sessionStorage.getItem('factory.page');
    return saved && /^[a-f0-9-]{36}$/.test(saved) ? saved : 'home';
  });
  const [hasDraft, setHasDraft] = useState(demo);
  const [draft, set] = useState(blank);
  const [art, setArt] = useState(false);
  const [mode, choose] = useState('create');
  const [url, setUrl] = useState('');
  const [error, warn] = useState('');
  const [busy, wait] = useState(false);
  const [filter, filterBy] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const detail = page !== 'new' && page !== 'home' ? page : '';
  const load = useCallback(
    (signal: AbortSignal) =>
      request<Office>(
        '?view=summary' + (detail ? '&run=' + encodeURIComponent(detail) : ''),
        undefined,
        signal,
      ),
    [detail],
  );
  const feed = usePolling(
    demo ? null : load,
    3000,
    'No se pudo actualizar la factoría. Comprueba el servicio local.',
  );
  const office: Office = feed.data ?? { root: '', keys: [], runs: [], selected: null };
  useEffect(() => {
    if (!demo) sessionStorage.setItem('factory.page', detail);
  }, [demo, detail]);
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
      if (route === '/create') {
        setHasDraft(false);
        set(blank());
        setUrl('');
      }
      feed.update({
        ...office,
        selected: result,
        runs: [summarizeRun(result), ...office.runs.filter((r) => r.id !== result.id)],
      });
      go(result.id);
    } catch (e) {
      warn((e as Error).message);
      feed.refresh();
    } finally {
      wait(false);
    }
  }
  const run = office.selected?.id === page ? office.selected : null;
  const paths = [...new Set([...office.runs.map((r) => r.project), ...projects])];
  function start(input = blank()) {
    if (hasDraft && !confirm('¿Descartar el borrador actual y empezar otra entrega?')) return;
    setHasDraft(true);
    setArt(false);
    set(input);
    choose(input.project ? 'open' : 'create');
    setUrl('');
    go('new');
  }
  const list = filterRuns(office.runs, filter, search, status);
  const statuses = [...new Set(office.runs.map((r) => r.status))];
  if (status && !statuses.includes(status)) statuses.push(status);
  const valid = page === 'new' && deliverySchema.safeParse(draft).success;
  return (
    <section className="fx">
      <div className="fx-bar fx-nav">
        <button disabled={busy} aria-pressed={page === 'home'} onClick={() => go('home')}>
          <Boxes size={16} />
          Entregas
        </button>
        <span className="spacer" />
        {hasDraft && page !== 'new' && (
          <button disabled={busy} onClick={() => go('new')}>
            Continuar borrador
          </button>
        )}
        {page === 'new' ? (
          <button
            disabled={busy}
            onClick={() => {
              if (!confirm('¿Descartar este borrador?')) return;
              setHasDraft(false);
              set(blank());
              setUrl('');
              go('home');
            }}
          >
            Descartar borrador
          </button>
        ) : (
          <button disabled={busy} className="fx-primary" onClick={() => start()}>
            <Plus size={16} />
            Nueva entrega
          </button>
        )}
      </div>
      {feed.error && (
        <div role="alert" className="fx-bar">
          {feed.error}
          <button onClick={feed.refresh}>Reintentar</button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {page === 'new' ? (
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
          <Suspense fallback={<p role="status">Cargando diseñador…</p>}>
            <FlowEditor flow={draft.flow} set={(flow) => set({ ...draft, flow })} roles={roles} />
          </Suspense>
          <label className="fx-check">
            <input
              type="checkbox"
              checked={art}
              disabled={demo || !office.imageTarget}
              onChange={(e) => setArt(e.target.checked)}
            />
            Generar imagen de progreso en Proyectos
            {!demo && !office.imageTarget && ' · Conecta un proveedor de imágenes en Ajustes'}
          </label>
          {art && (
            <small>
              Se enviarán el nombre de la carpeta, el objetivo y los títulos de los pasos a{' '}
              {office.imageTarget}. Puede generar cargos y sustituirá la imagen activa del proyecto.
            </small>
          )}
          <div className="fx-bar">
            <small>
              {demo
                ? 'Demostración · Solo simulación'
                : !draft.project.trim() || !draft.goal.trim()
                  ? 'Indica la ruta del proyecto y el objetivo para crear la entrega.'
                  : 'El borrador se conserva al cambiar de sección hasta que cierres o recargues la ventana.'}
            </small>
            <span className="spacer" />
            <button
              className="fx-primary"
              disabled={
                busy ||
                demo ||
                !valid ||
                (mode === 'clone' && !url.trim()) ||
                (art && !office.imageTarget)
              }
              onClick={() => void act('/create', { mode, url, input: draft, art })}
            >
              Crear entrega <ArrowRight size={16} />
            </button>
          </div>
        </>
      ) : run ? (
        <Execution
          key={run.id}
          run={run}
          keys={office.keys}
          duplicate={() =>
            start({ goal: run.goal, criteria: run.criteria, flow: run.flow, project: run.project })
          }
          busy={busy}
          submit={(op, step, text, session) =>
            void act('/action', { op, step, text, session, id: run.id, revision: run.revision })
          }
          openClaude={() => openClaude(run.project)}
        />
      ) : !demo && !feed.data ? (
        !feed.error && <p role="status">Cargando entregas…</p>
      ) : detail && office.runs.some((item) => item.id === detail) ? (
        <p role="status">Cargando entrega…</p>
      ) : (
        <>
          {detail && <p role="alert">La entrega solicitada ya no está disponible.</p>}
          <div className="fx-bar">
            <h2>Trabajo por proyecto</h2>
            {(office.runs.length > 0 || search || status) && (
              <>
                <input
                  type="search"
                  placeholder="Buscar entrega…"
                  aria-label="Buscar por objetivo, proyecto, flujo o identificador"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                <select
                  aria-label="Filtrar por estado"
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                >
                  <option value="">Todos los estados</option>
                  {statuses.map((value) => (
                    <option key={value}>{value}</option>
                  ))}
                </select>
              </>
            )}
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
          {!list.length && (search || status || filter) ? (
            <div className="fx-box">
              <p role="status">No hay entregas que coincidan con los filtros.</p>
              <div className="fx-bar">
                <button
                  onClick={() => {
                    filterBy('');
                    setStatus('');
                    setSearch('');
                  }}
                >
                  Limpiar filtros
                </button>
                {filter && (
                  <button onClick={() => start({ ...blank(), project: filter })}>
                    Crear en este proyecto
                  </button>
                )}
              </div>
            </div>
          ) : !list.length ? (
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
                    {r.project} · {r.flowName} · {new Date(r.created).toLocaleString('es')}
                  </small>
                </div>
                <span className="fx-progress">
                  <progress max={r.total || 1} value={r.done} aria-label="Pasos completados" />
                  <small>
                    {r.done} de {r.total} {r.total === 1 ? 'paso' : 'pasos'}
                  </small>
                </span>
                <span className="fx-run-status">{r.status}</span>
                <ArrowRight size={16} />
              </button>
            ))
          )}
        </>
      )}
    </section>
  );
}

type ExecProps = {
  run: Run;
  keys: string[];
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
      <DeliveryArt project={run.project} id={run.id} />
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
                {n.label} · {executor(n)} {n.model} {n.write ? ' · Escritura' : ''}
              </strong>
              <small>
                {n.instruction} · Entradas {n.needs.join(', ') || 'del proyecto'}
                {missingKey(n.engine, props.keys) && ' · Falta la clave en Ajustes → Conexiones'}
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
      <Suspense fallback={<p role="status">Cargando flujo…</p>}>
        <Graph flow={run.flow} selected={s.id} select={pick} run={run} />
      </Suspense>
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
          key={JSON.stringify([
            s.id,
            run.states[s.id]!.status,
            run.states[s.id]!.count,
            readiness(run, s),
          ])}
          {...props}
          s={s}
          select={pick}
        />
      </div>
      {run.board && run.board.length > 0 && (
        <div className="fx-box">
          <h2>Tablero de tareas</h2>
          <ul className="fx-board">
            {run.board.map((t) => (
              <li key={t.id}>
                <span className={'pill ' + (t.status === 'done' ? 'pill-ok' : 'pill-neutral')}>
                  {{ open: 'Libre', claimed: 'En curso', done: 'Hecha' }[t.status]}
                </span>{' '}
                #{t.id} {t.title}
                {t.owner && <small> · {t.owner}</small>}
                {t.note && <small> · {t.note}</small>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
function Inspector({
  run,
  s,
  submit,
  busy,
  openClaude,
  keys,
  select,
}: ExecProps & { s: Step; select: (id: string) => void }) {
  const [session, link] = useState<string>();
  const a = run.states[s.id]!;
  const [prompt, edit] = useState(() => contextFor(run, s));
  const [text, set] = useState('');
  const manual = ['human', 'claude'].includes(s.engine);
  const local = ['diff', 'check'].includes(s.engine);
  const keyMissing = missingKey(s.engine, keys);
  const missing = local ? [] : missingOutputs(run, s);
  const ready = readiness(run, s) === 'ready';
  return (
    <div className="fx-box">
      <h2>
        {s.label} · {executor(s)} {s.model}
      </h2>
      <small>
        {statusLabels[a.status]} · Intento {a.count}/{s.attempts}{' '}
        {a.session && ' · Hilo ' + a.session}
      </small>
      {a.consults && a.consults.length > 0 && (
        <small>
          Consultas a otros roles:{' '}
          {a.consults
            .map(
              (c) =>
                c.role +
                ' (' +
                new Date(c.at).toLocaleTimeString() +
                (c.ok ? ', respondida' : ', sin respuesta') +
                ')',
            )
            .join(' · ')}
        </small>
      )}
      {a.handoff && (
        <div className="fx-box">
          <h3>Traspaso al siguiente paso</h3>
          <pre>{renderHandoff(a.handoff)}</pre>
        </div>
      )}
      {a.output && <pre>{a.output}</pre>}
      {!run.paused && !run.cancelled && (
        <>
          {a.status === 'pending' &&
            (!ready ? (
              <p>Esperando dependencias.</p>
            ) : (
              <>
                {missing.length > 0 && (
                  <div className="fx-box">
                    <p>
                      Faltan resultados tras el reinicio. Repón los que necesites antes de
                      continuar.
                    </p>
                    <div className="fx-bar">
                      {missing.map((id) => (
                        <button key={id} onClick={() => select(id)}>
                          Reponer · {run.flow.steps.find((n) => n.id === id)?.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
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
                {isAcpEngine(s.engine) && (
                  <p>
                    {keyMissing
                      ? 'Añade la clave del proveedor en Ajustes → Conexiones.'
                      : s.write
                        ? 'Puede leer y editar archivos del proyecto. No ejecuta comandos.'
                        : 'Solo lectura.'}{' '}
                    {a.session ? 'Se intentará recuperar la sesión anterior.' : ''}
                  </p>
                )}
                {s.engine === 'codex' && (
                  <p>
                    {s.write
                      ? 'Puede editar archivos y ejecutar comandos en el proyecto.'
                      : 'Solo lectura.'}{' '}
                    {a.session ? 'Se reanudará el hilo anterior.' : ''}
                  </p>
                )}
                {isApiEngine(s.engine) && (
                  <p>
                    {keyMissing
                      ? 'Añade la clave del proveedor en Ajustes → Conexiones.'
                      : 'Esta solicitud usa la clave de pago del proveedor.'}
                  </p>
                )}
                <div className="fx-bar">
                  <button
                    disabled={busy || keyMissing || (!local && !(manual ? text : prompt).trim())}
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
          {(a.status === 'done' || a.status === 'failed') && a.output === undefined && (
            <>
              <label>
                Resultado no conservado tras el reinicio
                <textarea value={text} onChange={(e) => set(e.target.value)} />
              </label>
              <button disabled={busy || !text.trim()} onClick={() => submit('restore', s.id, text)}>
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
