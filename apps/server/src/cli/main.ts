import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { loadConfig } from '../config.js';
import { loadOrCreateToken } from '../token.js';
import { installSettings, uninstallSettings, type Settings } from './settings.js';

/**
 * Uso:
 *   pnpm hooks:install [--dry-run] [--force] [--settings <ruta>]
 *   pnpm hooks:uninstall [--dry-run] [--settings <ruta>]
 *
 * (No se llama `setup` porque `pnpm setup` es un comando integrado de pnpm.)
 */

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    'dry-run': { type: 'boolean', default: false },
    force: { type: 'boolean', default: false },
    settings: { type: 'string' },
  },
});

const command = positionals[0];
if (command !== 'install' && command !== 'uninstall') {
  console.error('Uso: hooks <install|uninstall> [--dry-run] [--force] [--settings <ruta>]');
  process.exit(2);
}

const configDir = process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude');
// pnpm ejecuta el script dentro de apps/server: una ruta relativa se resuelve
// desde la carpeta donde se lanzó el comando (INIT_CWD).
const path = values.settings
  ? resolve(process.env.INIT_CWD ?? process.cwd(), values.settings)
  : join(configDir, 'settings.json');
const current: Settings = existsSync(path)
  ? // Quita el BOM que añaden algunos editores de Windows (p. ej. el Bloc de notas).
    (JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, '')) as Settings)
  : {};

let next: Settings;
if (command === 'install') {
  const config = loadConfig();
  const token = loadOrCreateToken(config.home);
  const result = installSettings(current, { port: config.port, token, force: values.force });
  next = result.settings;
  if (result.conflicts.length > 0) {
    console.warn(
      'Ya tienes la telemetría de logs apuntando a otro destino; no la he cambiado.\n' +
        'Los hooks sí se instalan. Usa --force para redirigir la telemetría a AI Office.',
    );
  }
} else {
  next = uninstallSettings(current);
}

const output = `${JSON.stringify(next, null, 2)}\n`;
if (values['dry-run']) {
  console.log(output);
  process.exit(0);
}

if (existsSync(path)) {
  const backup = `${path}.bak-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  copyFileSync(path, backup);
  console.log(`Copia de seguridad: ${backup}`);
}
mkdirSync(dirname(path), { recursive: true });
writeFileSync(path, output, { mode: 0o600 });
console.log(
  command === 'install'
    ? `AI Office configurado en ${path}. Reinicia tus sesiones de Claude Code.`
    : `Configuración de AI Office eliminada de ${path}.`,
);
