import { useState } from 'react';
import { Background, Controls, ReactFlow, Position, MarkerType } from '@xyflow/react';
import { Plus, Trash2 } from 'lucide-react';
import {
  checkCommands,
  flowSchema,
  canWrite,
  isApiEngine,
  repairFailure,
  levels,
  step,
  engines,
  templates,
  readiness,
  createRun,
  settle,
  type Flow,
  type Role,
  type Step,
  type Run,
} from '@ai-office/shared';
import '@xyflow/react/dist/style.css';
import { statusLabels } from '../live/factory.js';

export function Graph({
  flow,
  selected,
  select,
  run,
  connect,
}: {
  flow: Flow;
  selected: string;
  select: (id: string) => void;
  run?: Run | undefined;
  connect?: (source: string, target: string) => void;
}) {
  const depth = levels(flow);
  const rows = new Map<number, number>();
  const nodes = flow.steps.map((s) => {
    const x = depth.get(s.id) ?? 0;
    const y = rows.get(x) ?? 0;
    rows.set(x, y + 1);
    const status = run?.states[s.id]?.status;
    return {
      id: s.id,
      position: { x: x * 222, y: y * 110 },
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
      selected: selected === s.id,
      className: 'fx-node ' + (status ?? ''),
      data: {
        label: (
          <>
            <strong>{s.label}</strong>
            <small>{status ? statusLabels[status] : engines[s.engine]}</small>
          </>
        ),
      },
    };
  });
  const edges = flow.steps.flatMap((s) =>
    s.needs.map((source) => ({
      id: JSON.stringify([source, s.id]),
      source,
      target: s.id,
      animated: run?.states[s.id]?.status === 'running',
      markerEnd: { type: MarkerType.ArrowClosed },
      label: s.when === 'failure' ? 'Fallo' : s.when === 'always' ? 'Siempre' : '',
    })),
  );
  return (
    <div className="fx-graph">
      <ReactFlow
        key={nodes.map((n) => n.position.x).join(',')}
        nodes={nodes}
        edges={edges}
        fitView
        fitViewOptions={{ minZoom: 0.45, maxZoom: 1 }}
        minZoom={0.15}
        onNodeClick={(_, n) => select(n.id)}
        onConnect={(e) => connect?.(e.source, e.target)}
        nodesConnectable={!!connect}
        nodesDraggable={false}
        deleteKeyCode={null}
      >
        <Background color="var(--border2)" />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}

function simulate(flow: Flow, fail: string) {
  const run = createRun({ project: 'demo', goal: 'demo', criteria: '', flow }, 'demo');
  run.automatic = true;
  const log: string[] = [];
  for (let i = 0; i < flow.steps.length * 10; i++) {
    settle(run);
    const batch = flow.steps
      .filter((s) => run.states[s.id]!.status === 'pending' && readiness(run, s) === 'ready')
      .slice(0, flow.parallel);
    if (!batch.length) break;
    log.push(batch.map((s) => s.label + (s.id === fail ? ' (fallo)' : '')).join(' + '));
    for (const s of batch) {
      const state = run.states[s.id]!;
      state.count++;
      state.status = s.id === fail ? 'failed' : 'done';
      state.output = 'Simulación';
    }
    for (const s of batch) if (s.id === fail) repairFailure(run, s);
  }
  return log.join(' → ');
}

export function FlowEditor({
  flow,
  set,
  roles = [],
}: {
  flow: Flow;
  set: (flow: Flow) => void;
  roles?: Role[];
}) {
  const [selected, select] = useState('');
  const [json, edit] = useState<string | null>(null);
  const [error, warn] = useState('');
  const [fail, choose] = useState('');
  const current = flow.steps.find((n) => n.id === selected) ?? flow.steps[0]!;
  const update = (patch: Partial<Step>, id = current.id) =>
    set({ ...flow, steps: flow.steps.map((n) => (n.id === id ? { ...n, ...patch } : n)) });
  const validation = flowSchema.safeParse(flow);
  function add() {
    const s = step(crypto.randomUUID(), 'Nuevo paso', 'human', [current.id]);
    set({ ...flow, steps: [...flow.steps, s] });
    select(s.id);
  }
  function apply() {
    try {
      const parsed = flowSchema.safeParse(JSON.parse(json!));
      if (!parsed.success) {
        warn(parsed.error.issues[0]!.message);
        return;
      }
      set(parsed.data);
      edit(null);
      warn('');
    } catch {
      warn('Revisa la sintaxis JSON');
    }
  }
  return (
    <>
      <div className="fx-bar">
        <h2>Diseñador de flujo</h2>
        <select
          aria-label="Cargar plantilla"
          value=""
          onChange={(e) => {
            set(structuredClone(templates[Number(e.target.value)]!));
            edit(null);
            choose('');
          }}
        >
          <option value="" disabled>
            Cargar plantilla…
          </option>
          {templates.map((t, i) => (
            <option key={i} value={i}>
              {t.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => edit(json === null ? JSON.stringify(flow, null, 2) : null)}
        >
          JSON
        </button>
        <button type="button" onClick={add} disabled={flow.steps.length >= 50}>
          <Plus size={15} />
          Paso
        </button>
      </div>
      {json !== null && (
        <div className="fx-box">
          <label>
            Importar o copiar definición
            <textarea rows={10} value={json} onChange={(e) => edit(e.target.value)} />
          </label>
          <button type="button" onClick={apply}>
            Aplicar JSON
          </button>
          {error}
        </div>
      )}
      <div className="fx-fields">
        <label>
          Nombre del flujo
          <input value={flow.name} onChange={(e) => set({ ...flow, name: e.target.value })} />
        </label>
        <label>
          Pasos simultáneos
          <input
            type="number"
            min={1}
            max={8}
            value={flow.parallel}
            onChange={(e) => set({ ...flow, parallel: Number(e.target.value) })}
          />
        </label>
      </div>
      <Graph
        flow={flow}
        selected={current.id}
        select={select}
        connect={(source, target) => {
          const s = flow.steps.find((n) => n.id === target);
          if (s && source !== target && !s.needs.includes(source))
            update({ needs: [...s.needs, source] }, target);
        }}
      />
      <div className="fx-split">
        <aside>
          {flow.steps.map((n, i) => (
            <button
              type="button"
              key={n.id}
              aria-pressed={n === current}
              onClick={() => select(n.id)}
            >
              <span>{i + 1}</span>
              {n.label}
            </button>
          ))}
        </aside>
        <div className="fx-box">
          <div className="fx-fields">
            <label>
              Paso
              <input value={current.label} onChange={(e) => update({ label: e.target.value })} />
            </label>
            <label>
              Ejecutor
              <select
                value={current.engine}
                onChange={(e) => {
                  const engine = e.target.value as Step['engine'];
                  update({
                    engine,
                    repair: undefined,
                    write: false,
                    model: '',
                    role: engine === 'role' ? roles[0]?.id : undefined,
                    instruction: engine === 'check' ? 'npm test' : '',
                  });
                }}
              >
                {Object.entries(engines).map(([v, label]) => (
                  <option key={v} value={v}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {current.engine === 'role' && (
            <label>
              Rol
              <select
                value={current.role ?? ''}
                onChange={(e) => update({ role: e.target.value || undefined })}
              >
                <option value="">Elige un rol</option>
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                    {r.agent ? '' : ' (sin agente)'}
                  </option>
                ))}
              </select>
            </label>
          )}
          {current.engine !== 'role' &&
            (canWrite(current.engine) || isApiEngine(current.engine)) && (
              <label>
                Modelo
                <input
                  placeholder={
                    canWrite(current.engine)
                      ? 'Predeterminado'
                      : current.engine === 'openrouter'
                        ? 'proveedor/modelo'
                        : 'Identificador del modelo'
                  }
                  value={current.model}
                  onChange={(e) => update({ model: e.target.value })}
                />
              </label>
            )}
          {canWrite(current.engine) && (
            <label className="fx-check">
              <input
                type="checkbox"
                checked={current.write}
                onChange={(e) => update({ write: e.target.checked })}
              />
              Permitir escritura en el proyecto
            </label>
          )}
          {current.engine === 'check' ? (
            <label>
              Comando
              <select
                value={current.instruction}
                onChange={(e) => update({ instruction: e.target.value })}
              >
                {checkCommands.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
          ) : (
            current.engine !== 'diff' && (
              <label>
                Instrucciones
                <textarea
                  rows={3}
                  value={current.instruction}
                  onChange={(e) => update({ instruction: e.target.value })}
                />
              </label>
            )
          )}
          <strong>Recibe resultados de</strong>
          <div className="fx-bar">
            {flow.steps
              .filter((s) => s !== current)
              .map((s) => (
                <label key={s.id} className="fx-check">
                  <input
                    type="checkbox"
                    checked={current.needs.includes(s.id)}
                    onChange={(e) =>
                      update({
                        needs: e.target.checked
                          ? [...current.needs, s.id]
                          : current.needs.filter((id) => id !== s.id),
                      })
                    }
                  />
                  {s.label}
                </label>
              ))}
          </div>
          <div className="fx-fields">
            <label>
              Ejecutar si
              <select
                value={current.when}
                onChange={(e) => update({ when: e.target.value as Step['when'] })}
              >
                <option value="success">Todos pasan</option>
                <option value="failure">Alguno falla</option>
                <option value="always">Siempre al terminar</option>
              </select>
            </label>
            <label>
              Intentos
              <input
                type="number"
                min={1}
                max={10}
                value={current.attempts}
                onChange={(e) => update({ attempts: Number(e.target.value) })}
              />
            </label>
            <label>
              Tiempo (s)
              <input
                type="number"
                min={5}
                max={3600}
                value={current.timeout}
                onChange={(e) => update({ timeout: Number(e.target.value) })}
              />
            </label>
          </div>
          {(current.engine === 'check' || current.repair) && (
            <label>
              Si falla la prueba en modo automático
              <select
                value={current.repair ?? ''}
                onChange={(e) => update({ repair: e.target.value || undefined })}
              >
                <option value="">Seguir las condiciones del flujo</option>
                {flow.steps
                  .filter((s) => s.write && current.needs.includes(s.id))
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      Solicitar corrección a {s.label} · máximo {s.attempts} intentos totales
                    </option>
                  ))}
              </select>
            </label>
          )}
          <button
            type="button"
            disabled={flow.steps.length === 1}
            onClick={() =>
              set({
                ...flow,
                steps: flow.steps
                  .filter((s) => s !== current)
                  .map((s) => ({
                    ...s,
                    needs: s.needs.filter((n) => n !== current.id),
                    repair: s.repair === current.id ? undefined : s.repair,
                  })),
              })
            }
          >
            <Trash2 size={14} />
            Eliminar paso
          </button>
        </div>
      </div>
      {validation.success ? (
        <div className="fx-box">
          <div className="fx-bar">
            <h2>Simulación sin consumo</h2>
            <select
              value={fail}
              aria-label="Simular fallo"
              onChange={(e) => choose(e.target.value)}
            >
              <option value="">Todo correcto</option>
              {flow.steps.map((s) => (
                <option key={s.id} value={s.id}>
                  Falla {s.label}
                </option>
              ))}
            </select>
          </div>
          <p>{simulate(flow, fail)}</p>
        </div>
      ) : (
        <p role="alert">{validation.error.issues[0]!.message}</p>
      )}
    </>
  );
}
