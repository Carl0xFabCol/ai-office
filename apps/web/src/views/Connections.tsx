import { useEffect, useState } from 'react';
import { Plug } from 'lucide-react';
import { apiEngines, engines, type ApiEngine } from '@ai-office/shared';
import { request } from '../live/factory.js';
import { ICON } from '../nav.js';
import { ImageSettings } from './ProjectArt.js';
import './factory.css';

export function Connections({ demo }: { demo: boolean }) {
  const [keys, setKeys] = useState<string[]>([]);
  const [stored, setStored] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [connecting, setConnecting] = useState(false);

  useEffect(() => {
    if (demo) return;
    let active = true;
    request<{ keys: string[]; stored: boolean }>('/key').then(
      (data) => {
        if (!active) return;
        setKeys(data.keys);
        setStored(data.stored);
      },
      () => active && setError('No se pudieron consultar las conexiones.'),
    );
    return () => {
      active = false;
    };
  }, [demo]);

  async function changeKey(engine: ApiEngine, key: string) {
    setBusy(true);
    setError('');
    try {
      const data = await request<{ keys: string[]; stored: boolean }>('/key', { engine, key });
      setKeys(data.keys);
      setStored(data.stored);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function connect(login: boolean) {
    setConnecting(true);
    setMsg('Conectando…');
    try {
      const { result } = await request<{ result: string }>('/codex', { login });
      setMsg(result);
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setConnecting(false);
    }
  }

  return (
    <section className="panel connections">
      <header className="panel-head">
        <Plug {...ICON} className="panel-icon" aria-hidden />
        <h2>Conexiones</h2>
      </header>
      <div className="fx">
        <div className="fx-fields">
          <div className="fx-box">
            <h3>Codex · ChatGPT</h3>
            <p className="muted">Usa la cuenta del cliente Codex instalado en este equipo.</p>
            <div className="fx-bar">
              <button disabled={demo || connecting} onClick={() => void connect(false)}>
                Comprobar sesión
              </button>
              <button disabled={demo || connecting} onClick={() => void connect(true)}>
                Conectar ChatGPT
              </button>
            </div>
            {msg.startsWith('https://') ? (
              <label>
                Abre esta dirección en tu navegador y después comprueba la sesión.
                <input readOnly value={msg} onFocus={(e) => e.target.select()} />
              </label>
            ) : (
              msg && <p role="status">{msg}</p>
            )}
          </div>
          <div className="fx-box">
            <h3>Claude Code · Cuenta personal</h3>
            <p className="muted">
              Inicia sesión en Claude Code. En cada paso asistido puedes copiar el contexto y traer
              la respuesta desde tu conversación de Proyectos.
            </p>
          </div>
        </div>
        <h3>Proveedores de API</h3>
        <p className="muted">
          {stored
            ? 'Las claves se guardan en el llavero del sistema (Administrador de credenciales de Windows) y se recuperan al reiniciar.'
            : 'Las claves se guardan en memoria hasta desconectarlas o cerrar el servicio.'}{' '}
          Se validan al usar el modelo. Las solicitudes de texto e imagen pueden generar cargos.
        </p>
        {error && <p role="alert">{error}</p>}
        <div className="fx-fields">
          {apiEngines.map((engine) => {
            const loaded = keys.includes(engine);
            return (
              <form
                className="fx-box"
                key={engine}
                onSubmit={(e) => {
                  e.preventDefault();
                  const form = e.currentTarget;
                  const key = String(new FormData(form).get('key') ?? '').trim();
                  if (!key) return;
                  void changeKey(engine, key);
                  form.reset();
                }}
              >
                <label>
                  <strong>{engines[engine]}</strong>
                  <span aria-live="polite" className={loaded ? 'ok' : ''}>
                    {loaded ? 'Clave cargada' : 'Sin clave'}
                  </span>
                  <input
                    required
                    disabled={demo || busy}
                    type="password"
                    autoComplete="off"
                    name="key"
                    maxLength={4096}
                    placeholder="Clave de API"
                  />
                </label>
                <div className="fx-bar">
                  <button disabled={demo || busy}>
                    {loaded ? 'Sustituir clave' : 'Usar clave'}
                  </button>
                  {loaded && (
                    <button
                      type="button"
                      disabled={demo || busy}
                      onClick={() => void changeKey(engine, '')}
                    >
                      Desconectar
                    </button>
                  )}
                </div>
              </form>
            );
          })}
        </div>
        {!demo && <ImageSettings keys={keys} />}
      </div>
    </section>
  );
}
