/**
 * Historial de sesiones: proyectos, sesiones pasadas y conversaciones leídas del disco.
 * El servicio nunca guarda este texto en su base de datos: lo lee al pedirlo y lo envía al panel.
 */

/** Estado de una sesión abierta ahora mismo en otra ventana (terminal, app de escritorio). */
export type OpenSessionStatus = 'busy' | 'idle';

export interface HistoryProject {
  /** Carpeta del proyecto: es también el `project` de los eventos de esa carpeta. */
  path: string;
  name: string;
  /** Sesiones guardadas en el historial. */
  sessions: number;
  /** Sesiones abiertas ahora mismo. */
  open: number;
  /** Última actividad (ISO) o null si nunca se ha usado Claude Code en ella. */
  lastActivity: string | null;
  /** Está dentro de la carpeta raíz de proyectos. */
  inRoot: boolean;
  /** La carpeta sigue existiendo en el disco. */
  exists: boolean;
  git: boolean;
}

export interface HistorySession {
  id: string;
  project: string;
  title: string;
  /** Primer mensaje del usuario, recortado. */
  firstPrompt: string | null;
  createdAt: string | null;
  lastActivity: string;
  gitBranch: string | null;
  model: string | null;
  /** Mensajes de la conversación principal (usuario y asistente). */
  messages: number;
  tokensIn: number;
  tokensOut: number;
  cacheRead: number;
  cacheWrite: number;
  /** Coste que calcula Claude Code, si lo registró. */
  usd: number | null;
  pullRequests: string[];
  open: OpenSessionStatus | null;
}

export interface ToolCall {
  id: string;
  name: string;
  /** Archivo, comando, patrón o descripción: lo que identifica la llamada de un vistazo. */
  label: string;
  /** Entrada completa en JSON, recortada. */
  input: string;
  result: string | null;
  isError: boolean;
}

export type ConversationBlock = { kind: 'text'; text: string } | { kind: 'tool'; tool: ToolCall };

export interface ConversationMessage {
  id: string;
  /** `system`: aviso de Claude Code, como el resumen de una conversación compactada. */
  role: 'user' | 'assistant' | 'system';
  ts: string | null;
  model: string | null;
  blocks: ConversationBlock[];
}

export interface ConversationPage {
  session: HistorySession;
  /** Mensajes totales de la conversación. */
  total: number;
  /** Posición del primer mensaje de esta página. */
  offset: number;
  messages: ConversationMessage[];
}

export interface Preferences {
  /** Carpeta cuyas subcarpetas se listan como proyectos. */
  projectsRoot: string;
}
