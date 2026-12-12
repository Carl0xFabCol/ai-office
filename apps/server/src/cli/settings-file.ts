import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Settings } from './settings.js';

/** `settings.json` de usuario de Claude Code. */
export function claudeSettingsPath(claudeDir = process.env.CLAUDE_CONFIG_DIR): string {
  return join(claudeDir ?? join(homedir(), '.claude'), 'settings.json');
}

export function readClaudeSettings(path: string): Settings {
  if (!existsSync(path)) return {};
  // Quita el BOM que añaden algunos editores de Windows (p. ej. el Bloc de notas).
  return JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, '')) as Settings;
}

/** Escribe el archivo tras guardar una copia del anterior. Devuelve la ruta de la copia. */
export function writeClaudeSettings(
  path: string,
  settings: Settings,
  now = new Date(),
): string | null {
  let backup: string | null = null;
  if (existsSync(path)) {
    backup = `${path}.bak-${now.toISOString().replace(/[:.]/g, '-')}`;
    copyFileSync(path, backup);
  }
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(settings, null, 2)}\n`, { mode: 0o600 });
  return backup;
}
