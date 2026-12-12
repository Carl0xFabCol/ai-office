import { existsSync, readdirSync, readFileSync, statSync, type Stats } from 'node:fs';
import { basename, isAbsolute, join, resolve } from 'node:path';
import type {
  ConversationBlock,
  ConversationMessage,
  ConversationPage,
  HistoryProject,
  HistorySession,
  OpenSessionStatus,
  ToolCall,
} from '@ai-office/shared';

/**
 * Historial de Claude Code: `~/.claude/projects/<carpeta codificada>/<sesión>.jsonl`, una
 * línea JSON por entrada, y `~/.claude/sessions/*.json`, un archivo por proceso abierto.
 *
 * Solo lectura. El texto de las conversaciones se lee al pedirlo y nunca se guarda en la
 * base de datos de AI Office. Es el único código que conoce el formato de estos archivos.
 */

export interface HistoryOptions {
  /** Carpeta de configuración de Claude Code (`CLAUDE_CONFIG_DIR` o `~/.claude`). */
  claudeDir: string;
  /** Carpeta cuyas subcarpetas se listan como proyectos aunque no tengan historial. */
  projectsRoot: string | null;
}

export class SessionNotFoundError extends Error {}

const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_ROOT_FOLDERS = 300;
const PROMPT_LENGTH = 160;
const TOOL_INPUT_LENGTH = 2000;
const TOOL_RESULT_LENGTH = 4000;

/** Clave para comparar rutas: en Windows no distinguen mayúsculas. */
function pathKey(path: string): string {
  const full = resolve(path).replace(/[\\/]+$/, '');
  return process.platform === 'win32' ? full.toLowerCase() : full;
}

function safeStat(path: string): Stats | null {
  try {
    return statSync(path);
  } catch {
    return null;
  }
}

function safeReaddir(path: string): string[] {
  try {
    return readdirSync(path);
  } catch {
    return [];
  }
}

export type Entry = Record<string, unknown>;

export function parseLines(text: string): Entry[] {
  const entries: Entry[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      const value: unknown = JSON.parse(line);
      if (value && typeof value === 'object') entries.push(value as Entry);
    } catch {
      // Una línea a medio escribir (sesión en curso) se ignora.
    }
  }
  return entries;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

// Texto de los mensajes del usuario --------------------------------------------------------

const TAG_BLOCK = (tag: string) => new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'g');

function matches(text: string, tag: string): string[] {
  return [...text.matchAll(TAG_BLOCK(tag))].map((m) => (m[1] ?? '').trim()).filter(Boolean);
}

/**
 * Lo que escribió la persona, sin las etiquetas que añade Claude Code (recordatorios,
 * comandos, mensajes reenviados por otras sesiones). Null si no queda nada que mostrar.
 */
export function cleanUserText(raw: string): string | null {
  let text = raw.replace(TAG_BLOCK('system-reminder'), '').trim();
  if (!text) return null;
  if (/^<local-command-(stdout|stderr|caveat)\b/.test(text)) return null;
  const command = matches(text, 'command-name')[0];
  if (command) {
    const args = matches(text, 'command-args')[0];
    return args ? `${command} ${args}` : command;
  }
  if (text.startsWith('<')) {
    // Mensajes que llegan de otra sesión o de la app: se muestran los de la persona.
    const fromPerson = [
      ...[...text.matchAll(/<message\b[^>]*>([\s\S]*?)<\/message>/g)].map((m) => m[1] ?? ''),
      ...[...text.matchAll(/<cited\b[^>]*author="user"[^>]*>([\s\S]*?)<\/cited>/g)].map(
        (m) => m[1] ?? '',
      ),
    ]
      .map((t) => t.trim())
      .filter(Boolean);
    if (fromPerson.length > 0) return fromPerson.join('\n\n');
    const note = matches(text, 'note')[0];
    if (note) return note;
    text = text.replace(/<[^>]+>/g, '').trim();
  }
  return text || null;
}

export function contentBlocks(message: unknown): unknown[] {
  if (!message || typeof message !== 'object') return [];
  const content = (message as { content?: unknown }).content;
  if (typeof content === 'string') return [{ type: 'text', text: content }];
  return Array.isArray(content) ? content : [];
}

export function firstUserText(entry: Entry): string | null {
  for (const block of contentBlocks(entry.message)) {
    const b = block as { type?: string; text?: unknown };
    if (b.type === 'text' && typeof b.text === 'string') {
      const text = cleanUserText(b.text);
      if (text) return text;
    }
  }
  return null;
}

export const isMain = (e: Entry) => e.isSidechain !== true && e.isMeta !== true;

// Resumen de una sesión -------------------------------------------------------------------

export interface SessionFile {
  id: string;
  path: string;
  stat: Stats;
}

type Summary = Omit<HistorySession, 'open' | 'project'> & { project: string | null };

const summaryCache = new Map<string, { key: string; summary: Summary }>();

/**
 * Resumen de una sesión, guardado en memoria mientras el archivo no cambie. El proyecto es
 * el primer `cwd` de la sesión, o la carpeta a la que se trasladó (`relocated`).
 */
function summarize(file: SessionFile): Summary {
  const key = `${file.stat.mtimeMs}:${file.stat.size}`;
  const cached = summaryCache.get(file.path);
  if (cached?.key === key) return cached.summary;

  let customTitle: string | null = null;
  let aiTitle: string | null = null;
  let firstPrompt: string | null = null;
  let createdAt: string | null = null;
  let gitBranch: string | null = null;
  let model: string | null = null;
  let usd: number | null = null;
  let messages = 0;
  let cwd: string | null = null;
  let relocated: string | null = null;
  const prs = new Set<string>();
  const usage = new Map<string, Record<string, unknown>>();

  for (const e of parseLines(readFileSync(file.path, 'utf8'))) {
    const ts = str(e.timestamp);
    if (ts && !createdAt) createdAt = ts;
    if (str(e.gitBranch)) gitBranch = str(e.gitBranch);
    cwd ??= str(e.cwd);
    switch (e.type) {
      case 'relocated':
        relocated = str(e.relocatedCwd) ?? relocated;
        break;
      case 'custom-title':
        customTitle = str(e.customTitle) ?? customTitle;
        break;
      case 'ai-title':
        aiTitle = str(e.aiTitle) ?? aiTitle;
        break;
      case 'cost-state':
        if (typeof e.totalCostUSD === 'number') usd = e.totalCostUSD;
        break;
      case 'pr-link':
        if (str(e.prUrl)) prs.add(e.prUrl as string);
        break;
      case 'user':
        if (!isMain(e) || e.isCompactSummary === true) break;
        if (firstUserText(e) !== null) {
          messages++;
          firstPrompt ??= firstUserText(e);
        }
        break;
      case 'assistant': {
        if (!isMain(e)) break;
        const message = e.message as { id?: unknown; model?: unknown; usage?: unknown } | null;
        if (str(message?.model) && message?.model !== '<synthetic>') model = str(message?.model);
        const id = str(message?.id) ?? str(e.uuid);
        if (id && message?.usage && typeof message.usage === 'object') {
          if (!usage.has(id)) messages++;
          usage.set(id, message.usage as Record<string, unknown>);
        }
        break;
      }
    }
  }

  let tokensIn = 0;
  let tokensOut = 0;
  let cacheRead = 0;
  let cacheWrite = 0;
  for (const u of usage.values()) {
    tokensIn += num(u.input_tokens);
    tokensOut += num(u.output_tokens);
    cacheRead += num(u.cache_read_input_tokens);
    cacheWrite += num(u.cache_creation_input_tokens);
  }

  const summary = {
    id: file.id,
    project: relocated ?? cwd,
    title: customTitle ?? aiTitle ?? (firstPrompt ? clip(firstPrompt, 80) : 'Sin título'),
    firstPrompt: firstPrompt ? clip(firstPrompt, PROMPT_LENGTH) : null,
    createdAt,
    lastActivity: file.stat.mtime.toISOString(),
    gitBranch,
    model,
    messages,
    tokensIn,
    tokensOut,
    cacheRead,
    cacheWrite,
    usd,
    pullRequests: [...prs],
  };
  summaryCache.set(file.path, { key, summary });
  return summary;
}

// Proyectos -------------------------------------------------------------------------------

/** Todas las sesiones del historial, la más reciente primero. */
export function sessionFiles(claudeDir: string): SessionFile[] {
  const root = join(claudeDir, 'projects');
  const files: SessionFile[] = [];
  for (const name of safeReaddir(root)) {
    const dir = join(root, name);
    if (!safeStat(dir)?.isDirectory()) continue;
    for (const f of safeReaddir(dir)) {
      if (!f.endsWith('.jsonl') || !SESSION_ID.test(f.slice(0, -6))) continue;
      const stat = safeStat(join(dir, f));
      if (stat?.isFile()) files.push({ id: f.slice(0, -6), path: join(dir, f), stat });
    }
  }
  return files.sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs);
}

/** Sesiones con su proyecto conocido. */
function summaries(claudeDir: string): (Summary & { project: string })[] {
  return sessionFiles(claudeDir)
    .map(summarize)
    .filter((s): s is Summary & { project: string } => s.project !== null);
}

/** Sesiones abiertas ahora mismo, según los archivos de proceso de Claude Code. */
export function openSessions(claudeDir: string): Map<string, OpenSessionStatus> {
  const open = new Map<string, OpenSessionStatus>();
  const dir = join(claudeDir, 'sessions');
  for (const name of safeReaddir(dir)) {
    if (!name.endsWith('.json')) continue;
    let data: Entry;
    try {
      data = JSON.parse(readFileSync(join(dir, name), 'utf8')) as Entry;
    } catch {
      continue;
    }
    const id = str(data.sessionId);
    if (!id || !isAlive(data.pid)) continue;
    open.set(id, data.status === 'busy' ? 'busy' : 'idle');
  }
  return open;
}

function isAlive(pid: unknown): boolean {
  if (typeof pid !== 'number' || !Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: el proceso existe pero es de otro usuario.
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

export function listProjects(options: HistoryOptions): HistoryProject[] {
  const open = openSessions(options.claudeDir);
  const projects = new Map<string, HistoryProject>();
  const rootKey = options.projectsRoot ? pathKey(options.projectsRoot) : null;
  const inRoot = (path: string) =>
    rootKey !== null && pathKey(join(path, '..')) === rootKey && pathKey(path) !== rootKey;

  const add = (path: string): HistoryProject => {
    const key = pathKey(path);
    let project = projects.get(key);
    if (!project) {
      project = {
        path,
        name: basename(path) || path,
        sessions: 0,
        open: 0,
        lastActivity: null,
        inRoot: inRoot(path),
        exists: safeStat(path)?.isDirectory() ?? false,
        git: existsSync(join(path, '.git')),
      };
      projects.set(key, project);
    }
    return project;
  };

  for (const session of summaries(options.claudeDir)) {
    const project = add(session.project);
    project.sessions++;
    if (open.has(session.id)) project.open++;
    if (!project.lastActivity || session.lastActivity > project.lastActivity) {
      project.lastActivity = session.lastActivity;
    }
  }

  if (options.projectsRoot) {
    const names = safeReaddir(options.projectsRoot)
      .filter((n) => !n.startsWith('.'))
      .slice(0, MAX_ROOT_FOLDERS);
    for (const name of names) {
      const path = join(options.projectsRoot, name);
      if (safeStat(path)?.isDirectory()) add(path);
    }
  }

  return [...projects.values()].sort((a, b) => {
    if (a.lastActivity !== b.lastActivity) {
      if (!a.lastActivity) return 1;
      if (!b.lastActivity) return -1;
      return a.lastActivity < b.lastActivity ? 1 : -1;
    }
    return a.name.localeCompare(b.name, 'es');
  });
}

export function listProjectSessions(options: HistoryOptions, project: string): HistorySession[] {
  if (!isAbsolute(project)) return [];
  const key = pathKey(project);
  const open = openSessions(options.claudeDir);
  return summaries(options.claudeDir)
    .filter((s) => pathKey(s.project) === key)
    .map((s) => ({ ...s, open: open.get(s.id) ?? null }));
}

function findSession(claudeDir: string, id: string): SessionFile {
  if (!SESSION_ID.test(id)) throw new SessionNotFoundError('Identificador de sesión no válido');
  const file = sessionFiles(claudeDir).find((f) => f.id === id);
  if (file) return file;
  throw new SessionNotFoundError('No existe esa sesión en el historial');
}

// Conversación ----------------------------------------------------------------------------

export function toolLabel(name: string, input: Record<string, unknown>): string {
  if (name === 'Agent' || name === 'Task') {
    const type = str(input.subagent_type);
    const description = str(input.description) ?? '';
    return type ? `${type}: ${description}` : description;
  }
  const value =
    str(input.file_path) ??
    str(input.notebook_path) ??
    str(input.command) ??
    str(input.pattern) ??
    str(input.url) ??
    str(input.query) ??
    str(input.description) ??
    str(input.skill) ??
    str(input.path) ??
    '';
  return clip(value.replace(/\s+/g, ' ').trim(), 140);
}

function resultText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((c: { type?: string; text?: unknown }) =>
      c.type === 'text' && typeof c.text === 'string'
        ? c.text
        : c.type === 'image'
          ? '[imagen]'
          : '',
    )
    .filter(Boolean)
    .join('\n');
}

/** Convierte las entradas del historial en mensajes: une los trozos de una misma respuesta
 *  y cuelga cada resultado de herramienta de la llamada que lo pidió. */
export function buildConversation(entries: Entry[]): ConversationMessage[] {
  const messages: ConversationMessage[] = [];
  const tools = new Map<string, ToolCall>();
  let lastAssistant = null as { id: string; message: ConversationMessage } | null;

  for (const e of entries) {
    if (e.type !== 'user' && e.type !== 'assistant') continue;
    if (!isMain(e)) continue;
    const ts = str(e.timestamp);
    const uuid = str(e.uuid) ?? `m${messages.length}`;

    if (e.type === 'assistant') {
      const message = e.message as { id?: unknown; model?: unknown } | null;
      const apiId = str(message?.id) ?? uuid;
      const model = str(message?.model);
      let target: ConversationMessage;
      if (lastAssistant?.id === apiId) {
        target = lastAssistant.message;
      } else {
        target = {
          id: uuid,
          role: 'assistant',
          ts,
          model: model === '<synthetic>' ? null : model,
          blocks: [],
        };
        messages.push(target);
        lastAssistant = { id: apiId, message: target };
      }
      for (const block of contentBlocks(e.message)) {
        const b = block as { type?: string; text?: unknown; id?: unknown; name?: unknown };
        if (b.type === 'text' && typeof b.text === 'string' && b.text.trim()) {
          target.blocks.push({ kind: 'text', text: b.text });
        } else if (b.type === 'tool_use') {
          const input = ((block as { input?: unknown }).input ?? {}) as Record<string, unknown>;
          const name = str(b.name) ?? 'herramienta';
          const tool: ToolCall = {
            id: str(b.id) ?? `${uuid}-${target.blocks.length}`,
            name,
            label: toolLabel(name, input),
            input: clip(JSON.stringify(input, null, 2), TOOL_INPUT_LENGTH),
            result: null,
            isError: false,
          };
          tools.set(tool.id, tool);
          target.blocks.push({ kind: 'tool', tool });
        }
      }
      continue;
    }

    // Usuario: resultados de herramientas o texto de la persona.
    const blocks: ConversationBlock[] = [];
    for (const block of contentBlocks(e.message)) {
      const b = block as { type?: string; text?: unknown; tool_use_id?: unknown };
      if (b.type === 'tool_result') {
        const tool = tools.get(str(b.tool_use_id) ?? '');
        if (tool) {
          tool.result = clip(
            resultText((block as { content?: unknown }).content),
            TOOL_RESULT_LENGTH,
          );
          tool.isError = (block as { is_error?: unknown }).is_error === true;
        }
      } else if (b.type === 'text' && typeof b.text === 'string') {
        const text = e.isCompactSummary === true ? b.text.trim() : cleanUserText(b.text);
        if (text) blocks.push({ kind: 'text', text });
      } else if (b.type === 'image') {
        blocks.push({ kind: 'text', text: '[imagen]' });
      }
    }
    if (blocks.length === 0) continue;
    lastAssistant = null;
    messages.push({
      id: uuid,
      role: e.isCompactSummary === true ? 'system' : 'user',
      ts,
      model: null,
      blocks,
    });
  }
  return messages.filter((m) => m.blocks.length > 0);
}

export interface PageOptions {
  offset?: number;
  limit: number;
}

/** Una página de la conversación. Sin `offset`, la última página. */
export function readConversation(
  options: HistoryOptions,
  id: string,
  page: PageOptions,
): ConversationPage {
  const file = findSession(options.claudeDir, id);
  const all = buildConversation(parseLines(readFileSync(file.path, 'utf8')));
  const offset =
    page.offset === undefined
      ? Math.max(0, all.length - page.limit)
      : Math.min(Math.max(0, page.offset), all.length);
  const summary = summarize(file);
  return {
    session: {
      ...summary,
      project: summary.project ?? '',
      open: openSessions(options.claudeDir).get(id) ?? null,
    },
    total: all.length,
    offset,
    messages: all.slice(offset, offset + page.limit),
  };
}

/** Carpeta de trabajo de una sesión del historial, o null si no existe. */
export function sessionProject(options: HistoryOptions, id: string): string | null {
  try {
    return summarize(findSession(options.claudeDir, id)).project;
  } catch (error) {
    if (error instanceof SessionNotFoundError) return null;
    throw error;
  }
}
