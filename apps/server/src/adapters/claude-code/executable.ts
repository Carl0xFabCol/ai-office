import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';

/**
 * Ejecutable de Claude Code para el Agent SDK. Por defecto el SDK usa el que trae en su
 * paquete; la app de escritorio no lo incluye (pesa cientos de MB) y usa el que tienes
 * instalado. `AI_OFFICE_CLAUDE_PATH` puede ser una ruta o `auto` (buscarlo).
 */
export function resolveClaudeExecutable(
  setting: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
  exists: (path: string) => boolean = existsSync,
): string | undefined {
  if (!setting) return undefined;
  if (setting !== 'auto') return setting;
  const names = process.platform === 'win32' ? ['claude.exe'] : ['claude'];
  const dirs = [
    join(env.USERPROFILE ?? env.HOME ?? homedir(), '.local', 'bin'),
    ...(env.PATH ?? env.Path ?? '').split(delimiter).filter(Boolean),
  ];
  for (const dir of dirs) {
    for (const name of names) {
      const path = join(dir, name);
      if (exists(path)) return path;
    }
  }
  return undefined;
}
