import type { BudgetLimits } from './budget.js';

/** Datos de la vista Ajustes que vienen del servicio. */
export interface AppSettings {
  port: number;
  /** Carpeta de datos de AI Office (token y base de datos). */
  home: string;
  dbPath: string;
  /** Carpeta de configuración de Claude Code. */
  claudeDir: string;
  /** `settings.json` de usuario de Claude Code donde se instalan los hooks. */
  claudeSettingsPath: string;
  /** Los hooks de AI Office están instalados en ese archivo. */
  hooksInstalled: boolean;
  /** Los hooks instalados apuntan a otro puerto u otro token: conviene reinstalarlos. */
  hooksOutdated: boolean;
  budget: BudgetLimits;
}

export interface HooksChange {
  installed: boolean;
  /** Copia de seguridad del archivo anterior, si existía. */
  backup: string | null;
  /** Variables de telemetría que apuntaban a otro destino y no se han tocado. */
  conflicts: string[];
}

/** Resultado de importar sesiones pasadas del historial de Claude Code. */
export interface ImportResult {
  /** Transcripts leídos. */
  files: number;
  /** Sesiones nuevas o completadas con esta importación. */
  sessions: number;
  /** Eventos nuevos guardados (los repetidos se ignoran). */
  events: number;
  /** Sesiones que ya llegaban por los hooks y no se importan. */
  skipped: number;
}
