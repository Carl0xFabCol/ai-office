// Prepara lo que la app de escritorio lleva dentro (src-tauri/resources/):
//   server/  el servicio compilado con sus dependencias de producción (sin enlaces simbólicos)
//   web/     la interfaz compilada, que sirve el propio servicio
//   node/    el Node.js con el que se compiló better-sqlite3, para que la versión siempre cuadre
//
// No incluye el Claude Code que trae el Agent SDK (cientos de MB): la app usa el que tienes
// instalado (AI_OFFICE_CLAUDE_PATH=auto).
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..', '..');
const out = resolve(here, '..', 'src-tauri', 'resources');

// Usar la misma instalación de pnpm que lanzó el script, incluso en Windows.
const pnpm = process.env.npm_execpath;
if (!pnpm) throw new Error('Ejecuta pnpm --filter @ai-office/desktop prepare:resources');
const run = (args) => {
  console.log('> pnpm', ...args);
  const js = /\.[cm]?js$/i.test(pnpm);
  execFileSync(js ? process.execPath : pnpm, js ? [pnpm, ...args] : args, {
    cwd: root,
    stdio: 'inherit',
  });
};

run(['--filter', '@ai-office/web', '--filter', '@ai-office/server', 'build']);

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

// Dependencias planas (node-linker=hoisted): el empaquetador de Tauri no sigue enlaces.
run([
  '--filter',
  '@ai-office/server',
  'deploy',
  '--prod',
  '--legacy',
  '--config.node-linker=hoisted',
  join(out, 'server'),
]);

const server = join(out, 'server');
// pnpm puede duplicar los lanzadores .bin de un despliegue dentro del monorepo.
rmSync(join(server, 'apps'), { recursive: true, force: true });
// La CLI se usa desde el repositorio. Tauri configura los hooks desde Ajustes.
rmSync(join(server, 'dist', 'setup.js'), { force: true });
const modules = join(server, 'node_modules');
// tsup ya incorpora shared en el servicio. No distribuir otra copia en TypeScript.
rmSync(join(modules, '@ai-office', 'shared'), { recursive: true, force: true });
// Claude Code empaquetado por el SDK (uno por plataforma): se usa el instalado.
const anthropic = join(modules, '@anthropic-ai');
if (existsSync(anthropic)) {
  for (const name of readdirSync(anthropic)) {
    if (/^claude-agent-sdk-(win32|darwin|linux)/.test(name)) {
      rmSync(join(anthropic, name), { recursive: true, force: true });
    }
  }
}
// Binarios precompilados de better-sqlite3 para otras plataformas.
const sqlite = join(modules, 'better-sqlite3');
const prebuilds = join(sqlite, 'prebuilds');
for (const name of ['src', 'deps', 'binding.gyp']) {
  rmSync(join(sqlite, name), { recursive: true, force: true });
}
if (existsSync(prebuilds)) {
  const own = `${process.platform}-${process.arch}`;
  for (const name of readdirSync(prebuilds)) {
    if (
      name !== own + '.node' &&
      !(process.platform === 'linux' && name === `linuxmusl-${process.arch}.node`)
    )
      rmSync(join(prebuilds, name), { recursive: true, force: true });
  }
}

cpSync(join(root, 'apps', 'web', 'dist'), join(out, 'web'), { recursive: true });

mkdirSync(join(out, 'node'), { recursive: true });
copyFileSync(
  process.execPath,
  join(out, 'node', process.platform === 'win32' ? 'node.exe' : 'node'),
);

const size = (path) =>
  statSync(path).isDirectory()
    ? readdirSync(path).reduce((sum, name) => sum + size(join(path, name)), 0)
    : statSync(path).size;
console.log(
  `Recursos listos en ${out} (${(size(out) / 1024 / 1024).toFixed(0)} MB, Node ${process.version})`,
);
