import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  Bot,
  ChevronRight,
  Eye,
  GitBranch,
  GitPullRequest,
  Info,
  RefreshCw,
  User,
  Wrench,
} from 'lucide-react';
import type {
  ConversationMessage,
  ConversationPage,
  ManagedSession,
  PermissionRequest,
  ToolCall,
} from '@ai-office/shared';
import type { ControlClient } from '../live/control.js';
import { clockTime, formatTokens, formatUsd, timeAgo } from '../live/format.js';
import { PAGE_SIZE, type HistoryClient } from '../live/history.js';
import { ICON } from '../nav.js';
import { Composer, isLive, ManagedPill, PermissionCard } from './Composer.js';
import { OpenPill } from './OpenPill.js';

interface Props {
  history: HistoryClient;
  control: ControlClient;
  sessionId: string;
  /** La sesión si se lanzó o reanudó desde el panel en esta ejecución del servicio. */
  managed: ManagedSession | undefined;
  /** Permisos pendientes de esta sesión. */
  permissions: PermissionRequest[];
  /** Sube cuando el servicio avisa de mensajes nuevos en esta conversación. */
  tick: number;
  /** Abre otra sesión (por ejemplo, la copia creada al bifurcar). */
  onOpenSession: (id: string) => void;
  now: number;
}

/** Cada cuánto se relee una sesión que está abierta en otra ventana. */
const REFRESH_MS = 4000;

interface Loaded {
  page: ConversationPage;
  /** Posición del primer mensaje cargado (puede ser anterior a la de la última página). */
  first: number;
  messages: ConversationMessage[];
}

/** Une la última página con los mensajes anteriores que ya se habían cargado. */
function mergeLatest(prev: Loaded | null, page: ConversationPage): Loaded {
  if (!prev || prev.page.session.id !== page.session.id || prev.first >= page.offset) {
    return { page, first: page.offset, messages: page.messages };
  }
  const earlier = prev.messages.slice(0, page.offset - prev.first);
  return { page, first: prev.first, messages: [...earlier, ...page.messages] };
}

export function Conversation(props: Props) {
  const { history, control, sessionId, managed, permissions, tick, now } = props;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const keepFromBottom = useRef<number | null>(null);

  const refresh = useCallback(
    () =>
      history.conversation(sessionId).then(
        (page) => {
          setLoaded((prev) => mergeLatest(prev, page));
          setError(null);
        },
        (e: Error) => setError(e.message),
      ),
    [history, sessionId],
  );

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Los avisos del servicio llegan mientras la sesión trabaja desde el panel.
  useEffect(() => {
    if (tick > 0) void refresh();
  }, [tick, refresh]);

  const live = isLive(managed);
  /** Abierta en otra ventana (no desde el panel): solo se puede mirar. */
  const elsewhere = !live && (loaded?.page.session.open ?? null) !== null;
  useEffect(() => {
    if (!elsewhere) return;
    const timer = setInterval(() => void refresh(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [elsewhere, refresh]);

  // Al llegar mensajes nuevos se baja al final, salvo que estés leyendo más arriba.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (keepFromBottom.current !== null) {
      el.scrollTop = el.scrollHeight - keepFromBottom.current;
      keepFromBottom.current = null;
    } else if (stick.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [loaded]);

  const loadEarlier = async () => {
    if (!loaded || loaded.first === 0) return;
    setLoading(true);
    try {
      const offset = Math.max(0, loaded.first - PAGE_SIZE);
      const page = await history.conversation(sessionId, offset);
      const el = scroller.current;
      keepFromBottom.current = el ? el.scrollHeight - el.scrollTop : null;
      setLoaded((prev) =>
        prev
          ? {
              ...prev,
              first: page.offset,
              messages: [...page.messages.slice(0, prev.first - page.offset), ...prev.messages],
            }
          : prev,
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  if (!loaded) {
    return (
      <section className="panel">
        <p className="muted">{error ?? 'Cargando la conversación…'}</p>
      </section>
    );
  }

  const { session } = loaded.page;
  return (
    <section className="panel conversation">
      <header className="panel-head">
        <h2 className="conversation-title">{session.title}</h2>
        {live ? (
          <ManagedPill session={managed!} waiting={permissions.length > 0} />
        ) : (
          <OpenPill open={session.open} />
        )}
        <span className="spacer" />
        <button
          type="button"
          className="icon-button"
          title="Actualizar"
          aria-label="Actualizar la conversación"
          onClick={() => void refresh()}
        >
          <RefreshCw {...ICON} aria-hidden />
        </button>
      </header>
      <div className="conversation-meta muted small">
        {session.model && <span>{session.model}</span>}
        {session.gitBranch && (
          <span>
            <GitBranch size={12} strokeWidth={1.75} aria-hidden /> {session.gitBranch}
          </span>
        )}
        <span>{formatTokens(session.tokensIn + session.tokensOut)} tokens</span>
        {session.usd !== null && <span>{formatUsd(session.usd)}</span>}
        <span>{timeAgo(session.lastActivity, now)}</span>
        <span className="mono">{session.id.slice(0, 8)}</span>
        {session.pullRequests.map((url) => (
          <a key={url} href={url} target="_blank" rel="noreferrer">
            <GitPullRequest size={12} strokeWidth={1.75} aria-hidden /> PR {url.split('/').at(-1)}
          </a>
        ))}
      </div>
      {elsewhere && (
        <p className="note small">
          <Eye size={14} strokeWidth={1.75} aria-hidden /> Abierta en otra ventana: se actualiza
          sola cada pocos segundos. Para escribir, ciérrala allí o escribe en una copia.
        </p>
      )}
      {error && <p className="danger small">{error}</p>}
      <div
        className="conversation-scroll"
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
      >
        {loaded.first > 0 && (
          <div className="conversation-earlier">
            <button
              type="button"
              className="button button-sm"
              disabled={loading}
              onClick={() => void loadEarlier()}
            >
              {loading ? 'Cargando…' : `Cargar anteriores (${loaded.first})`}
            </button>
          </div>
        )}
        {loaded.messages.length === 0 && (
          <p className="muted">Esta sesión no tiene mensajes que mostrar.</p>
        )}
        {loaded.messages.map((m, i) => (
          <Message
            key={m.id}
            message={m}
            continued={m.role === 'assistant' && loaded.messages[i - 1]?.role === 'assistant'}
          />
        ))}
      </div>
      {permissions.map((p) => (
        <PermissionCard key={p.id} request={p} control={control} />
      ))}
      <Composer
        control={control}
        sessionId={sessionId}
        managed={managed}
        elsewhere={elsewhere}
        onSent={(id) => {
          stick.current = true;
          if (id !== sessionId) props.onOpenSession(id);
        }}
      />
    </section>
  );
}

/** `continued`: sigue a otra respuesta del asistente, así que no repite la cabecera. */
function Message({ message, continued }: { message: ConversationMessage; continued: boolean }) {
  const Icon = message.role === 'user' ? User : message.role === 'system' ? Info : Bot;
  const who = message.role === 'user' ? 'Tú' : message.role === 'system' ? 'Claude Code' : 'Claude';
  return (
    <article className={`message message-${message.role}${continued ? ' message-continued' : ''}`}>
      {!continued && (
        <header className="message-head small muted">
          <Icon size={13} strokeWidth={1.75} aria-hidden />
          <span>{who}</span>
          {message.ts && <span className="time">{clockTime(message.ts)}</span>}
        </header>
      )}
      {message.role === 'system' ? (
        <details className="message-system">
          <summary>Conversación resumida para liberar contexto</summary>
          {message.blocks.map((b, i) =>
            b.kind === 'text' ? (
              <p key={i} className="message-text muted">
                {b.text}
              </p>
            ) : null,
          )}
        </details>
      ) : (
        message.blocks.map((b, i) =>
          b.kind === 'text' ? (
            <p key={i} className="message-text">
              {inline(b.text)}
            </p>
          ) : (
            <Tool key={b.tool.id || i} tool={b.tool} />
          ),
        )
      )}
    </article>
  );
}

function Tool({ tool }: { tool: ToolCall }) {
  return (
    <details className={`tool-call${tool.isError ? ' tool-error' : ''}`}>
      <summary>
        <ChevronRight size={13} strokeWidth={2} className="tool-chevron" aria-hidden />
        <Wrench size={13} strokeWidth={1.75} aria-hidden />
        <span className="tool-name">{tool.name}</span>
        <span className="tool-label mono">{tool.label}</span>
        {tool.isError && <span className="pill pill-danger">Error</span>}
      </summary>
      <div className="tool-body">
        <div className="muted small">Entrada</div>
        <pre>{tool.input}</pre>
        <div className="muted small">Resultado</div>
        <pre>{tool.result ?? 'Sin resultado todavía'}</pre>
      </div>
    </details>
  );
}

/** Formato mínimo del texto: `código` y **negrita**. El resto se muestra tal cual. */
function inline(text: string): ReactNode[] {
  return text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/g).map((part, i) => {
    if (part.length > 2 && part.startsWith('`') && part.endsWith('`')) {
      return <code key={i}>{part.slice(1, -1)}</code>;
    }
    if (part.length > 4 && part.startsWith('**') && part.endsWith('**')) {
      return <strong key={i}>{part.slice(2, -2)}</strong>;
    }
    return part;
  });
}
