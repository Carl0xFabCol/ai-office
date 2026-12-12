import { randomUUID } from 'node:crypto';
import type {
  CanUseTool,
  Options,
  PermissionResult,
  SDKUserMessage,
} from '@anthropic-ai/claude-agent-sdk';
import type {
  ControlPermissionMode,
  ControlState,
  ManagedSession,
  PermissionRequest,
} from '@ai-office/shared';
import { toolLabel } from './history.js';

/**
 * Sesiones de Claude Code lanzadas desde el panel con el Claude Agent SDK, que arranca el
 * Claude Code instalado con la cuenta del usuario. Cada sesión mantiene su proceso abierto
 * y recibe tus mensajes por una cola; la conversación se escribe en el historial de Claude
 * Code como cualquier otra, así que el panel la relee de ahí.
 */

/** Lo que el gestor necesita de `query()`: se puede sustituir en los tests. */
export interface QueryHandle extends AsyncIterable<unknown> {
  interrupt(): Promise<unknown>;
  close(): void;
}
export type QueryFn = (params: {
  prompt: AsyncIterable<SDKUserMessage>;
  options: Options;
}) => QueryHandle;

export interface ControlOptions {
  query: QueryFn;
  now: () => Date;
  /** Se llama cada vez que cambia el estado de las sesiones o de los permisos. */
  onChange: (state: ControlState) => void;
  /** Se llama cuando una conversación tiene mensajes nuevos en el disco. */
  onConversation: (sessionId: string) => void;
  maxSessions?: number;
  /** Ejecutable de Claude Code; sin él, el que trae el SDK. */
  claudePath?: string;
  /** Tiempo máximo para que Claude Code arranque y anuncie su sesión. */
  startTimeoutMs?: number;
}

export interface StartOptions {
  project: string;
  prompt: string;
  role: string | null;
  model: string | null;
  permissionMode: ControlPermissionMode;
  /** Reanudar esta sesión del historial. */
  resume?: string;
  /** Con `resume`: continuar en una copia nueva. */
  fork?: boolean;
}

export class ControlError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

const INPUT_LENGTH = 2000;

/** Cola de mensajes del usuario que el SDK consume como entrada continua. */
class Inbox implements AsyncIterable<SDKUserMessage> {
  private items: SDKUserMessage[] = [];
  private waiting: ((r: IteratorResult<SDKUserMessage>) => void) | null = null;
  private done = false;

  push(text: string) {
    const message: SDKUserMessage = {
      type: 'user',
      message: { role: 'user', content: text },
      parent_tool_use_id: null,
    } as SDKUserMessage;
    if (this.waiting) {
      const resolve = this.waiting;
      this.waiting = null;
      resolve({ value: message, done: false });
    } else this.items.push(message);
  }

  end() {
    this.done = true;
    this.waiting?.({ value: undefined, done: true });
    this.waiting = null;
  }

  [Symbol.asyncIterator](): AsyncIterator<SDKUserMessage> {
    return {
      next: () => {
        const item = this.items.shift();
        if (item) return Promise.resolve({ value: item, done: false });
        if (this.done) return Promise.resolve({ value: undefined, done: true });
        return new Promise((resolve) => (this.waiting = resolve));
      },
    };
  }
}

interface Live {
  session: ManagedSession;
  inbox: Inbox;
  query: QueryHandle;
}

interface Pending {
  request: PermissionRequest;
  resolve: (result: PermissionResult) => void;
}

type Message = { type?: string; subtype?: string; session_id?: string; is_error?: boolean };

export class ControlManager {
  private live = new Map<string, Live>();
  /** Sesiones terminadas en esta ejecución del servicio, para mostrar su estado final. */
  private ended = new Map<string, ManagedSession>();
  private pending = new Map<string, Pending>();
  private timers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(private readonly options: ControlOptions) {}

  state(): ControlState {
    return {
      sessions: [...this.ended.values(), ...[...this.live.values()].map((l) => l.session)].sort(
        (a, b) => (a.startedAt < b.startedAt ? 1 : -1),
      ),
      permissions: [...this.pending.values()].map((p) => p.request),
    };
  }

  isLive(id: string): boolean {
    return this.live.has(id);
  }

  /** Arranca Claude Code y espera a que anuncie su sesión. Devuelve la sesión ya creada. */
  async start(input: StartOptions): Promise<ManagedSession> {
    const max = this.options.maxSessions ?? 3;
    if (this.live.size >= max) {
      throw new ControlError(
        `Ya hay ${max} sesiones abiertas desde el panel. Detén alguna antes de abrir otra.`,
        429,
      );
    }
    if (input.resume && !input.fork && this.live.has(input.resume)) {
      throw new ControlError('Esa sesión ya está abierta en el panel', 409);
    }

    const now = this.options.now().toISOString();
    const inbox = new Inbox();
    const session: ManagedSession = {
      id: '',
      project: input.project,
      role: input.role,
      model: input.model,
      permissionMode: input.permissionMode,
      status: 'starting',
      error: null,
      startedAt: now,
      lastActivity: now,
    };
    let sessionRef: ManagedSession = session;
    const canUseTool: CanUseTool = (tool, toolInput, opts) =>
      this.askPermission(sessionRef.id, tool, toolInput, opts.decisionReason ?? null, opts.signal);

    const query = this.options.query({
      prompt: inbox,
      options: {
        cwd: input.project,
        permissionMode: input.permissionMode,
        ...(this.options.claudePath ? { pathToClaudeCodeExecutable: this.options.claudePath } : {}),
        canUseTool,
        ...(input.model ? { model: input.model } : {}),
        ...(input.role ? { agent: input.role } : {}),
        ...(input.resume ? { resume: input.resume } : {}),
        ...(input.resume && input.fork ? { forkSession: true } : {}),
      },
    });
    inbox.push(input.prompt);

    const iterator = query[Symbol.asyncIterator]();
    const id = await this.waitForInit(iterator, query, inbox);
    sessionRef = { ...session, id, status: 'working' };
    const live: Live = { session: sessionRef, inbox, query };
    this.ended.delete(id);
    this.live.set(id, live);
    this.changed();
    void this.consume(id, iterator);
    return sessionRef;
  }

  private async waitForInit(
    iterator: AsyncIterator<unknown>,
    query: QueryHandle,
    inbox: Inbox,
  ): Promise<string> {
    const timeoutMs = this.options.startTimeoutMs ?? 60_000;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new ControlError('Claude Code no ha arrancado a tiempo', 504)),
        timeoutMs,
      );
    });
    const read = (async () => {
      for (;;) {
        const next = await iterator.next();
        if (next.done) throw new ControlError('Claude Code se ha cerrado al arrancar', 502);
        const m = next.value as Message;
        if (m.type === 'system' && m.subtype === 'init' && m.session_id) return m.session_id;
      }
    })();
    try {
      return await Promise.race([read, timeout]);
    } catch (error) {
      inbox.end();
      query.close();
      if (error instanceof ControlError) throw error;
      throw new ControlError(`No se pudo arrancar Claude Code: ${(error as Error).message}`, 502);
    } finally {
      clearTimeout(timer);
    }
  }

  /** Lee los mensajes de la sesión hasta que termine y mantiene su estado al día. */
  private async consume(id: string, iterator: AsyncIterator<unknown>) {
    let error: string | null = null;
    try {
      for (;;) {
        const next = await iterator.next();
        if (next.done) break;
        const m = next.value as Message;
        if (m.type === 'assistant' || m.type === 'user') {
          this.update(id, { status: 'working' });
          this.conversationChanged(id);
        } else if (m.type === 'result') {
          this.update(id, {
            status: 'idle',
            error: m.is_error ? 'El último turno terminó con un error' : null,
          });
          this.conversationChanged(id);
        }
      }
    } catch (e) {
      error = (e as Error).message;
    }
    this.finish(id, error);
  }

  private finish(id: string, error: string | null) {
    const live = this.live.get(id);
    if (!live) return;
    this.live.delete(id);
    live.inbox.end();
    for (const [key, p] of this.pending) {
      if (p.request.sessionId === id) {
        p.resolve({ behavior: 'deny', message: 'La sesión se ha cerrado' });
        this.pending.delete(key);
      }
    }
    this.ended.set(id, {
      ...live.session,
      status: error ? 'error' : 'stopped',
      error,
      lastActivity: this.options.now().toISOString(),
    });
    this.changed();
    this.conversationChanged(id);
  }

  send(id: string, text: string) {
    const live = this.live.get(id);
    if (!live) throw new ControlError('Esa sesión no está abierta en el panel', 404);
    live.inbox.push(text);
    this.update(id, { status: 'working' });
  }

  async interrupt(id: string) {
    const live = this.live.get(id);
    if (!live) throw new ControlError('Esa sesión no está abierta en el panel', 404);
    await live.query.interrupt();
  }

  /** Cierra el proceso de Claude Code. La sesión queda en el historial y se puede reanudar. */
  stop(id: string) {
    const live = this.live.get(id);
    if (!live) throw new ControlError('Esa sesión no está abierta en el panel', 404);
    live.inbox.end();
    live.query.close();
    this.finish(id, null);
  }

  decide(requestId: string, allow: boolean, message?: string) {
    const pending = this.pending.get(requestId);
    if (!pending) throw new ControlError('Esa petición ya no está pendiente', 404);
    this.pending.delete(requestId);
    pending.resolve(
      allow
        ? { behavior: 'allow' }
        : { behavior: 'deny', message: message || 'El usuario lo ha denegado desde AI Office' },
    );
    this.update(pending.request.sessionId, {});
    this.changed();
  }

  closeAll() {
    for (const id of [...this.live.keys()]) this.stop(id);
  }

  private askPermission(
    sessionId: string,
    tool: string,
    input: Record<string, unknown>,
    reason: string | null,
    signal: AbortSignal,
  ): Promise<PermissionResult> {
    return new Promise((resolve) => {
      const request: PermissionRequest = {
        id: randomUUID(),
        sessionId,
        tool,
        label: toolLabel(tool, input),
        input: clip(JSON.stringify(input, null, 2)),
        reason,
        requestedAt: this.options.now().toISOString(),
      };
      // Claude Code espera la entrada tal cual si se permite sin cambios.
      const done = (result: PermissionResult) =>
        resolve(result.behavior === 'allow' ? { behavior: 'allow', updatedInput: input } : result);
      this.pending.set(request.id, { request, resolve: done });
      signal.addEventListener('abort', () => {
        if (this.pending.delete(request.id)) {
          done({ behavior: 'deny', message: 'Cancelado' });
          this.changed();
        }
      });
      this.changed();
    });
  }

  private update(id: string, patch: Partial<ManagedSession>) {
    const live = this.live.get(id);
    if (!live) return;
    live.session = { ...live.session, ...patch, lastActivity: this.options.now().toISOString() };
    this.changed();
  }

  private changed() {
    this.options.onChange(this.state());
  }

  /** Avisa de cambios en la conversación, como mucho cada 300 ms por sesión. */
  private conversationChanged(id: string) {
    if (this.timers.has(id)) return;
    this.timers.set(
      id,
      setTimeout(() => {
        this.timers.delete(id);
        this.options.onConversation(id);
      }, 300),
    );
  }
}

function clip(text: string): string {
  return text.length > INPUT_LENGTH ? `${text.slice(0, INPUT_LENGTH)}…` : text;
}
