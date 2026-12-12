import { useCallback, useEffect, useState } from 'react';
import { History, Monitor, Server, Wallet } from 'lucide-react';
import type { AppSettings, BudgetStatus } from '@ai-office/shared';
import { autostartEnabled, isDesktop, setAutostart } from '../live/desktop.js';
import { formatUsd } from '../live/format.js';
import type { SettingsClient } from '../live/settings.js';
import { ICON } from '../nav.js';

type Message = { ok: boolean; text: string } | null;

function Feedback({ message }: { message: Message }) {
  return message ? (
    <p className={`small ${message.ok ? 'ok' : 'danger'}`} role="status">
      {message.text}
    </p>
  ) : null;
}

/** Servicio local y hooks de Claude Code. */
export function ServicePanel({ client }: { client: SettingsClient }) {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [message, setMessage] = useState<Message>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    () => client.get().then(setSettings, (e: Error) => setMessage({ ok: false, text: e.message })),
    [client],
  );
  useEffect(() => {
    if (client.enabled) void load();
  }, [client, load]);

  const change = async (action: 'install' | 'uninstall') => {
    setBusy(true);
    try {
      const result = await client.hooks(action);
      const parts = [
        action === 'install'
          ? 'Hooks instalados. Reinicia tus sesiones de Claude Code.'
          : 'Hooks quitados.',
      ];
      if (result.backup) parts.push(`Copia de seguridad: ${result.backup}`);
      if (result.conflicts.length > 0) {
        parts.push('La telemetría ya apuntaba a otro destino y no se ha cambiado.');
      }
      setMessage({ ok: true, text: parts.join(' ') });
      await load();
    } catch (e) {
      setMessage({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel">
      <header className="panel-head">
        <Server {...ICON} className="panel-icon" aria-hidden />
        <h2>Servicio y conexión con Claude Code</h2>
        <span className="spacer" />
        {settings &&
          (settings.hooksInstalled && !settings.hooksOutdated ? (
            <span className="pill pill-ok">Hooks instalados</span>
          ) : settings.hooksOutdated ? (
            <span className="pill pill-warn">Hooks desactualizados</span>
          ) : (
            <span className="pill pill-neutral">Hooks sin instalar</span>
          ))}
      </header>
      {!client.enabled ? (
        <p className="muted">En la demostración no hay servicio.</p>
      ) : settings ? (
        <>
          <dl className="facts">
            <dt>Dirección</dt>
            <dd className="mono">http://127.0.0.1:{settings.port}</dd>
            <dt>Datos</dt>
            <dd className="mono">{settings.home}</dd>
            <dt>Base de datos</dt>
            <dd className="mono">{settings.dbPath}</dd>
            <dt>Claude Code</dt>
            <dd className="mono">{settings.claudeSettingsPath}</dd>
          </dl>
          <p className="muted small">
            Los hooks y la telemetría se escriben en tu <code>settings.json</code> de Claude Code,
            con copia de seguridad antes de cada cambio. Nunca bloquean a Claude Code.
          </p>
          <div className="form-actions">
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={() => void change('install')}
            >
              {settings.hooksInstalled ? 'Reinstalar hooks' : 'Instalar hooks'}
            </button>
            {settings.hooksInstalled && (
              <button
                type="button"
                className="button button-danger"
                disabled={busy}
                onClick={() => {
                  if (confirm('¿Quitar los hooks de AI Office de Claude Code?')) {
                    void change('uninstall');
                  }
                }}
              >
                Desinstalar
              </button>
            )}
          </div>
        </>
      ) : null}
      <Feedback message={message} />
    </section>
  );
}

const toNumber = (text: string): number | null => {
  const value = Number(text.replace(',', '.'));
  return text.trim() === '' || !Number.isFinite(value) || value <= 0 ? null : value;
};

/** Límites de gasto. Solo avisan: nunca detienen a los agentes. */
export function BudgetPanel({ client, status }: { client: SettingsClient; status: BudgetStatus }) {
  const [daily, setDaily] = useState(status.limits.dailyUsd?.toString() ?? '');
  const [session, setSession] = useState(status.limits.sessionUsd?.toString() ?? '');
  const [message, setMessage] = useState<Message>(null);

  const save = async () => {
    try {
      const limits = await client.setBudget({
        dailyUsd: toNumber(daily),
        sessionUsd: toNumber(session),
      });
      setDaily(limits.dailyUsd?.toString() ?? '');
      setSession(limits.sessionUsd?.toString() ?? '');
      setMessage({ ok: true, text: 'Límites guardados' });
    } catch (e) {
      setMessage({ ok: false, text: (e as Error).message });
    }
  };

  return (
    <section className="panel">
      <header className="panel-head">
        <Wallet {...ICON} className="panel-icon" aria-hidden />
        <h2>Presupuesto</h2>
        <span className="spacer" />
        <span className={status.dailyExceeded ? 'pill pill-warn' : 'muted small'}>
          Hoy {formatUsd(status.todayUsd)}
        </span>
      </header>
      <p className="muted small">
        Al superar un límite verás un aviso ámbar y, en la app de escritorio, una notificación del
        sistema. Solo avisa: los agentes siguen trabajando. Vacío para no usar límite.
      </p>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="form-row">
          <label>
            <span>Límite diario (USD)</span>
            <input
              inputMode="decimal"
              value={daily}
              disabled={!client.enabled}
              placeholder="Sin límite"
              onChange={(e) => setDaily(e.target.value)}
            />
          </label>
          <label>
            <span>Límite por sesión (USD)</span>
            <input
              inputMode="decimal"
              value={session}
              disabled={!client.enabled}
              placeholder="Sin límite"
              onChange={(e) => setSession(e.target.value)}
            />
          </label>
        </div>
        <div className="form-actions">
          <button type="submit" className="button" disabled={!client.enabled}>
            Guardar límites
          </button>
        </div>
      </form>
      <Feedback message={message} />
    </section>
  );
}

/** Importa sesiones pasadas de los transcripts de Claude Code. */
export function ImportPanel({ client }: { client: SettingsClient }) {
  const [message, setMessage] = useState<Message>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const r = await client.importHistory();
      setMessage({
        ok: true,
        text:
          r.events === 0
            ? `No hay nada nuevo: ${r.files} transcripts revisados.`
            : `${r.sessions} sesiones importadas (${r.events} eventos) de ${r.files} transcripts.` +
              (r.skipped > 0 ? ` ${r.skipped} ya llegaban por los hooks.` : ''),
      });
    } catch (e) {
      setMessage({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="panel">
      <header className="panel-head">
        <History {...ICON} className="panel-icon" aria-hidden />
        <h2>Importar historial</h2>
      </header>
      <p className="muted small">
        Añade a Sesiones y Consumo las sesiones pasadas de Claude Code. Solo se guardan resúmenes y
        números (tokens y el coste total si Claude Code lo registró; si no, el coste queda en 0).
        Puedes repetirlo: no duplica nada.
      </p>
      <button
        type="button"
        className="button"
        disabled={!client.enabled || busy}
        onClick={() => void run()}
      >
        {busy ? 'Importando…' : 'Importar sesiones pasadas'}
      </button>
      <Feedback message={message} />
    </section>
  );
}

/** Opciones que solo existen en la app de escritorio. */
export function DesktopPanel() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [message, setMessage] = useState<Message>(null);
  useEffect(() => {
    void autostartEnabled().then(setEnabled);
  }, []);
  if (!isDesktop()) return null;
  return (
    <section className="panel">
      <header className="panel-head">
        <Monitor {...ICON} className="panel-icon" aria-hidden />
        <h2>App de escritorio</h2>
      </header>
      <label className="check">
        <input
          type="checkbox"
          checked={enabled === true}
          disabled={enabled === null}
          onChange={(e) => {
            const next = e.target.checked;
            setAutostart(next).then(
              () => {
                setEnabled(next);
                setMessage(null);
              },
              (err: Error) => setMessage({ ok: false, text: err.message }),
            );
          }}
        />
        Abrir AI Office al iniciar sesión en Windows
      </label>
      <p className="muted small">
        Al cerrar la ventana, AI Office sigue en la bandeja del sistema recibiendo eventos. Para
        salir del todo, usa Salir en el icono de la bandeja.
      </p>
      <Feedback message={message} />
    </section>
  );
}
