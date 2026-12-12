// Prepara lo que la app de escritorio lleva dentro (src-tauri/resources/):
//   server/  el servicio compilado con sus dependencias de producción (sin enlaces simbólicos)
//   web/     la interfaz compilada, que sirve el propio servicio
//   node/    el Node.js con el que se compiló better-sqlite3, para que la versión siempre cuadre
//
// No incluye el Claude Code que trae el Agent SDK (cientos de MB): la app usa el que tienes
// instalado (AI_OFFICE_CLAUDE_PATH=auto).
import { execSync } from 'node:child_process';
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

// Por la shell para encontrar pnpm también en Windows (pnpm.cmd); rutas entre comillas.
const quote = (arg) => (/[\s"&|<>^]/.test(arg) ? `"${arg.replace(/"/g, '\\"')}"` : arg);
const run = (args, cwd = root) => {
  const line = ['pnpm', ...args].map(quote).join(' ');
  console.log(`> ${line}`);
  execSync(line, { cwd, stdio: 'inherit' });
};

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

run(['--filter', '@ai-office/web', '--filter', '@ai-office/server', 'build']);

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
for (const extra of [
  'src',
  'test',
  'tsconfig.json',
  'tsup.config.ts',
  'vitest.config.ts',
  'drizzle.config.ts',
]) {
  rmSync(join(server, extra), { recursive: true, force: true });
}

const modules = join(server, 'node_modules');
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
const prebuilds = join(modules, 'better-sqlite3', 'prebuilds');
if (existsSync(prebuilds)) {
  const own = `${process.platform}-${process.arch}`;
  for (const name of readdirSync(prebuilds)) {
    if (!name.startsWith(own)) rmSync(join(prebuilds, name), { recursive: true, force: true });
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
