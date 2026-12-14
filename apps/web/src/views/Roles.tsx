import { useCallback, useEffect, useState } from 'react';
import { Bot, FileCode, Plus, Trash, UserCog } from 'lucide-react';
import {
  AGENT_ID,
  agentEngines,
  agentListSchema,
  engines,
  type Agent,
  type Role,
  type RoleInput,
} from '@ai-office/shared';
import { ProjectPicker } from '../components/ProjectPicker.js';
import type { OfficeActions, RoleFileStatus } from '../live/actions.js';
import { ICON } from '../nav.js';

interface Props {
  roles: Role[];
  project: string | null;
  projects: string[];
  onProject: (project: string) => void;
  actions: OfficeActions;
}

const NEW = '__nuevo__';
const MODELS = ['opus', 'sonnet', 'haiku'];

const blank: RoleInput = {
  id: '',
  name: '',
  description: '',
  tools: null,
  model: null,
  instructions: '',
};

const FILE_STATE: Record<RoleFileStatus['state'], string> = {
  same: 'Al día',
  different: 'Distinto',
  missing: 'No existe',
};

function RoleForm({
  initial,
  isNew,
  onSave,
  onDelete,
}: {
  initial: RoleInput;
  isNew: boolean;
  onSave: (input: RoleInput) => Promise<void>;
  onDelete?: () => void;
}) {
  const [input, setInput] = useState(initial);
  const [tools, setTools] = useState(initial.tools?.join(', ') ?? '');
  const set = (patch: Partial<RoleInput>) => setInput((i) => ({ ...i, ...patch }));
  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        const list = tools
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean);
        void onSave({ ...input, tools: list.length > 0 ? list : null });
      }}
    >
      <div className="form-row">
        <label>
          <span>Nombre</span>
          <input
            required
            maxLength={60}
            value={input.name}
            onChange={(e) => set({ name: e.target.value })}
          />
        </label>
        <label>
          <span>Identificador (nombre del agente)</span>
          <input
            required
            pattern="[a-z0-9][a-z0-9\-]{0,39}"
            title="Minúsculas, números y guiones"
            className="mono"
            value={input.id}
            disabled={!isNew}
            onChange={(e) => set({ id: e.target.value })}
          />
        </label>
      </div>
      <label>
        <span>Descripción (cuándo usar este agente)</span>
        <textarea
          required
          rows={2}
          maxLength={300}
          value={input.description}
          onChange={(e) => set({ description: e.target.value })}
        />
      </label>
      <div className="form-row">
        <label>
          <span>Herramientas, separadas por comas (vacío: todas)</span>
          <input className="mono" value={tools} onChange={(e) => setTools(e.target.value)} />
        </label>
        <label>
          <span>Modelo</span>
          <select
            value={input.model ?? ''}
            onChange={(e) => set({ model: e.target.value || null })}
          >
            <option value="">Heredar de la sesión</option>
            {[...new Set([...MODELS, ...(input.model ? [input.model] : [])])].map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label>
        <span>Instrucciones</span>
        <textarea
          rows={8}
          value={input.instructions}
          onChange={(e) => set({ instructions: e.target.value })}
        />
      </label>
      <div className="form-actions">
        <button type="submit" className="button button-primary">
          {isNew ? 'Crear rol' : 'Guardar'}
        </button>
        {onDelete && (
          <button type="button" className="button button-danger" onClick={onDelete}>
            <Trash {...ICON} aria-hidden /> Eliminar rol
          </button>
        )}
      </div>
    </form>
  );
}

function AgentSelect({
  role,
  agents,
  actions,
  onError,
}: {
  role: Role;
  agents: Agent[];
  actions: OfficeActions;
  onError: (message: string | null) => void;
}) {
  const known = agents.some((a) => a.id === role.agent);
  return (
    <label className="form">
      <span>Agente que hace el trabajo de este rol en la Factoría</span>
      <select
        value={known ? (role.agent ?? '') : ''}
        onChange={(e) =>
          actions.assignAgent(role.id, e.target.value || null).then(
            () => onError(null),
            (err: Error) => onError(err.message),
          )
        }
      >
        <option value="">Sin agente</option>
        {agents.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name} · {engines[a.engine]}
          </option>
        ))}
      </select>
    </label>
  );
}

function AgentLibrary({
  agents,
  onSave,
}: {
  agents: Agent[];
  onSave: (list: Agent[]) => Promise<void>;
}) {
  const [draft, setDraft] = useState(agents);
  const set = (index: number, patch: Partial<Agent>) =>
    setDraft((list) => list.map((a, i) => (i === index ? { ...a, ...patch } : a)));
  const valid = agentListSchema.safeParse(draft);
  const changed = JSON.stringify(draft) !== JSON.stringify(agents);
  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid.success) void onSave(valid.data);
      }}
    >
      <p className="muted small">
        Un agente es quién trabaja: ejecutor, modelo y credencial. Los pasos de rol de la Factoría
        usan el agente asignado al rol, así que cambiarlo aquí cambia el proveedor sin tocar los
        flujos. El modelo vacío usa el predeterminado del ejecutor.
      </p>
      <ul className="agent-list">
        {draft.map((agent, index) => (
          <li key={index} className="form-row agent-row">
            <input
              aria-label="Identificador"
              className="mono"
              required
              pattern={AGENT_ID.source.slice(1, -1)}
              title="Minúsculas, números y guiones"
              value={agent.id}
              onChange={(e) => set(index, { id: e.target.value })}
            />
            <input
              aria-label="Nombre"
              required
              maxLength={60}
              value={agent.name}
              onChange={(e) => set(index, { name: e.target.value })}
            />
            <select
              aria-label="Ejecutor"
              value={agent.engine}
              onChange={(e) => set(index, { engine: e.target.value as Agent['engine'] })}
            >
              {agentEngines.map((engine) => (
                <option key={engine} value={engine}>
                  {engines[engine]}
                </option>
              ))}
            </select>
            <input
              aria-label="Modelo"
              className="mono"
              placeholder="Predeterminado"
              maxLength={128}
              value={agent.model}
              onChange={(e) => set(index, { model: e.target.value })}
            />
            <button
              type="button"
              className="button button-danger"
              aria-label={'Quitar ' + agent.name}
              onClick={() => setDraft((list) => list.filter((_, i) => i !== index))}
            >
              <Trash {...ICON} aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      {!valid.success && changed && (
        <p className="danger small">{valid.error.issues[0]?.message ?? 'Revisa los agentes'}</p>
      )}
      <div className="form-actions">
        <button
          type="button"
          className="button"
          onClick={() =>
            setDraft((list) => [
              ...list,
              {
                id: 'agente-' + (list.length + 1),
                name: 'Nuevo agente',
                engine: 'codex',
                model: '',
              },
            ])
          }
        >
          <Plus {...ICON} aria-hidden /> Añadir agente
        </button>
        <button
          type="submit"
          className="button button-primary"
          disabled={!changed || !valid.success}
        >
          Guardar agentes
        </button>
      </div>
    </form>
  );
}

function RoleFiles({
  project,
  roles,
  actions,
  onError,
}: {
  project: string;
  roles: Role[];
  actions: OfficeActions;
  onError: (message: string | null) => void;
}) {
  const [files, setFiles] = useState<RoleFileStatus[] | null>(null);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let cancelled = false;
    actions.roleFiles(project).then(
      (result) => {
        if (!cancelled) setFiles(result);
      },
      (e: Error) => {
        if (!cancelled) {
          setFiles(null);
          onError(e.message);
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [actions, project, roles, refresh, onError]);

  const pending = files?.filter((f) => f.state !== 'same').length ?? 0;
  return (
    <>
      <p className="muted small">
        Cada rol se escribe como agente con nombre en <code>.claude/agents/&lt;id&gt;.md</code>.
        Lanza una sesión con un rol usando <code>claude --agent &lt;id&gt;</code>.
      </p>
      {files && (
        <ul className="file-list">
          {files.map((f) => (
            <li key={f.id}>
              <span className="mono">{f.id}.md</span>
              <span className={f.state === 'same' ? 'ok' : 'muted'}>{FILE_STATE[f.state]}</span>
              {f.state === 'different' && (
                <button
                  type="button"
                  className="link-button small"
                  title="Sustituye el rol guardado por el contenido del archivo"
                  onClick={() =>
                    actions.importRole(f.id, project).then(
                      () => setRefresh((n) => n + 1),
                      (e: Error) => onError(e.message),
                    )
                  }
                >
                  Usar el archivo
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="form-actions">
        <button
          type="button"
          className="button"
          disabled={files !== null && pending === 0}
          onClick={() =>
            actions.writeRoleFiles(project).then(
              () => {
                onError(null);
                setRefresh((n) => n + 1);
              },
              (e: Error) => onError(e.message),
            )
          }
        >
          {pending > 0 ? `Escribir ${pending} archivos` : 'Archivos al día'}
        </button>
      </div>
    </>
  );
}

export function Roles({ roles, project, projects, onProject, actions }: Props) {
  const [selected, setSelected] = useState<string | null>(roles[0]?.id ?? null);
  const [error, setError] = useState<string | null>(null);
  const [agents, setAgents] = useState<Agent[]>([]);
  useEffect(() => {
    let cancelled = false;
    actions.listAgents().then(
      (list) => {
        if (!cancelled) setAgents(list);
      },
      (e: Error) => {
        if (!cancelled) setError(e.message);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [actions]);
  const saveAgents = useCallback(
    async (list: Agent[]) => {
      try {
        setAgents(await actions.saveAgents(list));
        setError(null);
      } catch (e) {
        setError((e as Error).message);
      }
    },
    [actions],
  );
  const current = selected === NEW ? null : (roles.find((r) => r.id === selected) ?? roles[0]);
  const isNew = selected === NEW || !current;

  const save = async (input: RoleInput) => {
    if (isNew && roles.some((r) => r.id === input.id)) {
      setError(`Ya existe el rol ${input.id}`);
      return;
    }
    try {
      if (isNew) await actions.createRole(input);
      else await actions.updateRole(input);
      setError(null);
      setSelected(input.id);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const remove = (role: Role) => {
    const withFile = actions.canUseFiles && project !== null;
    const message = withFile
      ? `¿Eliminar el rol ${role.name}? También se borrará .claude/agents/${role.id}.md de ${project}.`
      : `¿Eliminar el rol ${role.name}?`;
    if (!confirm(message)) return;
    actions.deleteRole(role.id, withFile ? project : null).then(
      () => {
        setError(null);
        setSelected(roles.find((r) => r.id !== role.id)?.id ?? null);
      },
      (e: Error) => setError(e.message),
    );
  };

  return (
    <div className="roles-view">
      <section className="panel role-list">
        <header className="panel-head">
          <UserCog {...ICON} className="panel-icon" aria-hidden />
          <h2>Roles</h2>
          <span className="muted">{roles.length}</span>
          <span className="spacer" />
          <button type="button" className="button" onClick={() => setSelected(NEW)}>
            <Plus {...ICON} aria-hidden /> Nuevo rol
          </button>
        </header>
        <ul className="activity">
          {roles.map((role) => (
            <li key={role.id}>
              <button
                type="button"
                className={`activity-item${!isNew && current?.id === role.id ? ' selected' : ''}`}
                onClick={() => setSelected(role.id)}
              >
                <span className="activity-main">
                  <span className="activity-name">{role.name}</span>
                  <span className="activity-summary">{role.description}</span>
                </span>
                <span className="activity-side muted">
                  {agents.find((a) => a.id === role.agent)?.name ?? 'Sin agente'}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>
      <div className="role-side">
        <section className="panel">
          <header className="panel-head">
            <h2>{isNew ? 'Nuevo rol' : current.name}</h2>
          </header>
          {error && (
            <p className="danger" role="alert">
              {error}
            </p>
          )}
          {!isNew && (
            <AgentSelect role={current} agents={agents} actions={actions} onError={setError} />
          )}
          <RoleForm
            key={isNew ? NEW : `${current.id}@${current.updatedAt}`}
            initial={isNew ? blank : current}
            isNew={isNew}
            onSave={save}
            {...(isNew ? {} : { onDelete: () => remove(current) })}
          />
        </section>
        <section className="panel">
          <header className="panel-head">
            <Bot {...ICON} className="panel-icon" aria-hidden />
            <h2>Agentes</h2>
            <span className="muted">{agents.length}</span>
          </header>
          <AgentLibrary key={JSON.stringify(agents)} agents={agents} onSave={saveAgents} />
        </section>
        <section className="panel">
          <header className="panel-head">
            <FileCode {...ICON} className="panel-icon" aria-hidden />
            <h2>Archivos de agente en el proyecto</h2>
          </header>
          <ProjectPicker project={project} projects={projects} onChange={onProject} />
          {!actions.canUseFiles ? (
            <p className="muted">
              En la demostración no se leen ni escriben archivos. Arranca el servicio para
              sincronizar los roles con un proyecto.
            </p>
          ) : project ? (
            <RoleFiles project={project} roles={roles} actions={actions} onError={setError} />
          ) : (
            <p className="muted">Elige un proyecto para escribir sus agentes.</p>
          )}
        </section>
      </div>
    </div>
  );
}
