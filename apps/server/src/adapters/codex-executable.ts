import { accessSync, constants, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, isAbsolute, join } from 'node:path';

function executable(path: string) {
  try {
    accessSync(path, constants.X_OK);
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

// Codex Desktop instala el binario en una subcarpeta que cambia con cada versión.
function desktopBins(root: string) {
  try {
    return readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => join(root, entry.name, 'codex.exe'))
      .map((file) => ({ file, time: statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0 }))
      .sort((a, b) => b.time - a.time)
      .map(({ file }) => file);
  } catch {
    return [];
  }
}

export function resolveCodexExecutable(
  env: NodeJS.ProcessEnv = process.env,
  windows = process.platform === 'win32',
) {
  const override = env.AI_OFFICE_CODEX_PATH?.trim();
  if (override && override !== 'auto') {
    if (!isAbsolute(override) || !executable(override))
      throw new Error(
        'Revisa AI_OFFICE_CODEX_PATH. Indica la ruta absoluta al ejecutable de Codex.',
      );
    return override;
  }
  const home = env.USERPROFILE || env.HOME || homedir();
  const dirs = (env.PATH ?? env.Path ?? '')
    .split(delimiter)
    .map((dir) => dir.replace(/^"|"$/g, ''));
  dirs.push(join(home, '.local', 'bin'));
  if (windows) dirs.push(join(env.APPDATA || join(home, 'AppData', 'Roaming'), 'npm'));
  else
    dirs.push('/opt/homebrew/bin', '/usr/local/bin', '/Applications/Codex.app/Contents/Resources');
  for (const dir of dirs.filter(isAbsolute)) {
    const file = join(dir, windows ? 'codex.exe' : 'codex');
    if (executable(file)) return file;
    // Los lanzadores npm .cmd no se pueden ejecutar con spawn sin un intérprete.
    if (windows) {
      const cli = join(dir, 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
      if (executable(cli)) return cli;
    }
  }
  if (windows) {
    const local = env.LOCALAPPDATA || join(home, 'AppData', 'Local');
    const bin = join(local, 'OpenAI', 'Codex', 'bin');
    const file = [join(bin, 'codex.exe'), ...desktopBins(bin)].find(executable);
    if (file) return file;
  }
  throw new Error(
    'No se encontró Codex. Instálalo o indica su ejecutable en AI_OFFICE_CODEX_PATH.',
  );
}
