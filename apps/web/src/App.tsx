import { useEffect, useState } from 'react';
import type { AgentEvent } from '@ai-office/shared';

type Theme = 'dark' | 'light';
type Health = 'checking' | 'ok' | 'down';

export function App() {
  const [theme, setTheme] = useState<Theme>('dark');
  const [health, setHealth] = useState<Health>('checking');
  const [events, setEvents] = useState<AgentEvent[]>([]);

  useEffect(() => {
    fetch('/health')
      .then((res) => setHealth(res.ok ? 'ok' : 'down'))
      .catch(() => setHealth('down'));
    fetch('/api/events/sample?count=20')
      .then((res) => res.json() as Promise<{ events: AgentEvent[] }>)
      .then((body) => setEvents(body.events))
      .catch(() => setEvents([]));
  }, []);

  return (
    <div className={`app ${theme === 'light' ? 't-light' : 't-dark'}`}>
      <header className="header">
        <span className="brand">AI Office</span>
        <span className="muted">Fase 0 · base del proyecto</span>
        <span className="spacer" />
        {health === 'ok' && (
          <span className="pill pill-ok">
            <span className="dot" />
            Servicio conectado
          </span>
        )}
        {health === 'down' && (
          <span className="pill pill-warn">
            <span className="dot" />
            Servicio sin respuesta
          </span>
        )}
        <button
          type="button"
          className="button"
          onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
        >
          {theme === 'light' ? 'Tema oscuro' : 'Tema claro'}
        </button>
      </header>
      <main>
        <section className="panel" aria-label="Eventos de ejemplo">
          <h1 style={{ margin: '0 0 12px', fontSize: 18 }}>Eventos de ejemplo</h1>
          <ul className="log">
            {events.map((event) => (
              <li key={event.id}>
                <span className="time">{event.ts.slice(11, 19)}</span>
                <span className="kind">{event.kind}</span>
                <span className={event.status === 'ok' ? '' : event.status}>{event.summary}</span>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </div>
  );
}
