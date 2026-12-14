import { useEffect, useState } from 'react';
import { Check, ImagePlus, Layers, RotateCw } from 'lucide-react';
import {
  imageDefaults,
  type ArtDashboard,
  type ArtPlan,
  type ImageSettingsValue,
} from '@ai-office/shared';
import { request } from '../live/factory.js';
import { usePolling } from '../live/usePolling.js';
import './art.css';

const loadArt = (signal: AbortSignal) => request<ArtDashboard>('/art', undefined, signal);

export function useArt(disabled = false) {
  return usePolling(disabled ? null : loadArt, 3000, 'No se pudo actualizar el progreso visual.');
}
type Dashboard = ReturnType<typeof useArt>;
export function ImageSettings({ keys }: { keys: string[] }) {
  const [value, set] = useState<ImageSettingsValue>();
  const [message, notify] = useState('');
  useEffect(() => {
    let active = true;
    request<ArtDashboard>('/art').then(
      (d) => {
        if (active) set(d.settings);
      },
      () => notify('No se pudo leer la configuración.'),
    );
    return () => {
      active = false;
    };
  }, []);
  if (!value) return <small>{message || 'Cargando modelo…'}</small>;
  const provider =
    value.provider === 'auto'
      ? keys.includes('openai')
        ? 'openai'
        : 'openrouter'
      : value.provider;
  return (
    <form
      className="fx-box"
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          await request('/art/settings', value);
          notify('Preferencia guardada para las próximas imágenes.');
        } catch (e) {
          notify((e as Error).message);
        }
      }}
    >
      <h2>Imágenes de progreso</h2>
      <label>
        Proveedor de imágenes
        <select
          value={value.provider}
          onChange={(e) => {
            set({ provider: e.target.value as ImageSettingsValue['provider'], model: '' });
            notify('');
          }}
        >
          <option value="auto">Automático · priorizar calidad</option>
          <option value="openai">OpenAI</option>
          <option value="openrouter">OpenRouter</option>
        </select>
      </label>
      {value.provider === 'auto' ? (
        <small>
          Se usa {imageDefaults.openai} si hay clave de OpenAI y, en su defecto,{' '}
          {imageDefaults.openrouter} con OpenRouter.
        </small>
      ) : (
        <label>
          Modelo de la API de imágenes
          <input
            placeholder={imageDefaults[provider]}
            maxLength={128}
            value={value.model}
            onChange={(e) => {
              set({ ...value, model: e.target.value });
              notify('');
            }}
          />
        </label>
      )}
      <small>
        {keys.includes(provider)
          ? 'Selección actual · ' + provider + ' · ' + (value.model || imageDefaults[provider])
          : 'Falta una clave de imagen compatible.'}
      </small>
      <div className="fx-bar">
        <button>Guardar modelo</button>
        <small role="status">{message}</small>
      </div>
    </form>
  );
}

function Artwork({ version, plan }: { version: string; plan: ArtPlan }) {
  const [src, set] = useState('');
  const [focus, highlight] = useState(-1);
  useEffect(() => {
    let active = true;
    request<{ src: string }>('/art/image', { version }).then(
      (r) => {
        if (active) set(r.src);
      },
      () => {
        if (active) set('error');
      },
    );
    return () => {
      active = false;
    };
  }, [version]);
  const done = plan.parts.filter((p) => p.done).length;
  const count = plan.parts.length;
  return (
    <div className="art-layout">
      <div
        className="art-board"
        role="img"
        aria-label={'Construcción de ' + plan.title + ' · ' + done + ' de ' + count}
      >
        {src && src !== 'error' ? (
          <>
            <img src={src} alt="" />
            {(count ? plan.parts : [{ done: false, label: '' }]).map((part, i) => (
              <div
                key={i}
                title={part.label}
                className={
                  'art-level ' + (part.done ? 'revealed ' : '') + (i === focus ? 'focused' : '')
                }
              />
            ))}
          </>
        ) : (
          <span>{src ? 'Imagen no disponible' : 'Cargando…'}</span>
        )}
      </div>
      <div className="art-detail">
        <div className="art-row">
          <strong>
            {done} de {count} hitos
          </strong>
          <span className="spacer" />
          <strong>{count ? Math.round((done / count) * 100) : 0}%</strong>
        </div>
        <progress value={done} max={count || 1} />
        {!count && <small>Las piezas aparecerán al registrar las primeras tareas.</small>}
        <ol onMouseLeave={() => highlight(-1)}>
          {plan.parts.map((p, i) => (
            <li key={i} className={p.done ? 'built' : ''} onMouseEnter={() => highlight(i)}>
              <span>{p.done ? <Check size={14} aria-label="Completado" /> : i + 1}</span>
              {p.label}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
export function ArtPanel({
  dashboard,
  project,
  delivery,
}: {
  dashboard: Dashboard;
  project: string;
  delivery?: string;
}) {
  const { data, error } = dashboard;
  const [choice, choose] = useState('');
  const [busy, wait] = useState(false);
  const [message, warn] = useState('');
  if (!data) return <small>{error || 'Cargando progreso…'}</small>;
  const current = data.images.find((i) => i.project === project);
  const plans = data.plans.filter((p) => p.project === project);
  if (!plans.some((p) => p.id === 'tasks'))
    plans.push({ project, id: 'tasks', title: 'Tareas registradas', parts: [] });
  const plan = plans.find((p) => p.id === (delivery || choice || current?.plan)) ?? plans[0]!;
  const same = current?.plan === plan.id;
  const active = same && current.enabled;
  const cached = same && !!current.version;
  async function change(op: string) {
    wait(true);
    warn('');
    try {
      dashboard.update(await request<ArtDashboard>('/art', { project, plan: plan.id, op }));
      choose('');
    } catch (e) {
      warn((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <div className="art-panel">
      <div className="art-row">
        <Layers size={16} />
        <strong>Progreso visual</strong>
        {!delivery && plans.length > 1 && (
          <select
            aria-label="Plan de progreso"
            value={plan.id}
            onChange={(e) => choose(e.target.value)}
          >
            {plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title} · {p.parts.length} hitos
              </option>
            ))}
          </select>
        )}
        <span className="spacer" />
        {active && (
          <button
            className="button button-sm"
            disabled={busy}
            onClick={() => void change('disable')}
          >
            Desactivar
          </button>
        )}
      </div>
      {active && current.version && (
        <Artwork key={current.version} version={current.version} plan={plan} />
      )}
      {active && current.model && <small>{current.model}</small>}
      {active && current.generating ? (
        <div className="art-row" role="status">
          <RotateCw size={14} />
          Generando imagen… Puedes continuar trabajando.
        </div>
      ) : (
        <div className="art-row">
          {(!cached || active) && (
            <small>
              {data.target
                ? 'Se enviarán el nombre, el objetivo y los títulos de los hitos a ' +
                  data.target +
                  '. Puede generar cargos.'
                : 'Conecta OpenAI u OpenRouter en Ajustes para generar imágenes.'}{' '}
              {!same && current?.version ? 'La nueva imagen sustituirá a la anterior.' : ''}
            </small>
          )}
          <button
            className="button button-sm"
            disabled={busy || (!data.target && (!cached || !!active))}
            onClick={() => void change(active && cached ? 'regenerate' : 'enable')}
          >
            <ImagePlus size={15} />
            {cached
              ? active
                ? 'Regenerar imagen'
                : 'Reactivar imagen'
              : active
                ? 'Reintentar'
                : 'Activar y generar'}
          </button>
        </div>
      )}
      {(message || error || (active && current.error)) && (
        <small role="alert">{message || error || current?.error}</small>
      )}
    </div>
  );
}
export function DeliveryArt({ project, id }: { project: string; id: string }) {
  const dashboard = useArt();
  return <ArtPanel dashboard={dashboard} project={project} delivery={id} />;
}
