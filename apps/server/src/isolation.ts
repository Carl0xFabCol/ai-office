import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { local } from './adapters/factory.js';

/**
 * Copias aisladas para los agentes que escriben en paralelo. Cada paso trabaja en su propio
 * árbol de trabajo de Git, creado a partir del estado actual de la carpeta (incluidos los
 * cambios sin commit de pasos anteriores), y al terminar sus cambios se aplican a la carpeta
 * del proyecto en el orden en que terminan. Nunca se crean commits ni ramas en el proyecto:
 * las instantáneas son objetos sueltos que Git elimina con el tiempo.
 */

const IDENTITY = {
  GIT_AUTHOR_NAME: 'AI Office',
  GIT_AUTHOR_EMAIL: 'ai-office@localhost',
  GIT_COMMITTER_NAME: 'AI Office',
  GIT_COMMITTER_EMAIL: 'ai-office@localhost',
};

/** Copia exacta de los bytes: sin conversiones de fin de línea entre proyecto y copia. */
const RAW = ['-c', 'core.autocrlf=false', '-c', 'core.safecrlf=false'];

export interface Tree {
  project: string;
  path: string;
  base: string;
}

/** La carpeta es la raíz de un repositorio (o de un árbol de trabajo) de Git. */
export const isRepository = (project: string) => existsSync(join(project, '.git'));

/** Operaciones de Git en serie por repositorio: evita bloqueos entre pasos simultáneos. */
const queues = new Map<string, Promise<unknown>>();
function serial<T>(key: string, task: () => Promise<T>): Promise<T> {
  const previous = queues.get(key) ?? Promise.resolve();
  const next = previous.then(task, task);
  queues.set(
    key,
    next.catch(() => undefined),
  );
  return next;
}

/** Instantánea del árbol de trabajo (archivos no ignorados) como commit suelto. */
export async function snapshot(cwd: string, signal: AbortSignal, parent?: string) {
  const index = join(tmpdir(), 'ai-office-index-' + randomBytes(8).toString('hex'));
  const env = { ...IDENTITY, GIT_INDEX_FILE: index };
  const git = (...args: string[]) => local('git', [...RAW, ...args], cwd, signal, env);
  try {
    await git('add', '-A', '--', '.');
    const tree = await git('write-tree');
    const head = parent ?? (await git('rev-parse', '--verify', '-q', 'HEAD').catch(() => ''));
    return await git('commit-tree', tree, ...(head ? ['-p', head] : []), '-m', 'AI Office');
  } finally {
    rmSync(index, { force: true });
  }
}

export function openTree(project: string, path: string, signal: AbortSignal): Promise<Tree> {
  return serial(project, async () => {
    const git = (...args: string[]) => local('git', [...RAW, ...args], project, signal);
    const base = await snapshot(project, signal);
    await git('worktree', 'remove', '--force', path).catch(() => undefined);
    rmSync(path, { recursive: true, force: true });
    await git('worktree', 'prune');
    mkdirSync(join(path, '..'), { recursive: true });
    await git('worktree', 'add', '--detach', path, base);
    return { project, path, base };
  });
}

/**
 * Aplica a la carpeta del proyecto los cambios hechos en la copia. Si otro paso ya cambió las
 * mismas líneas, no aplica nada, conserva la copia para revisarla y devuelve el error.
 */
export function integrate(tree: Tree, signal: AbortSignal): Promise<string> {
  return serial(tree.project, async () => {
    const git = (...args: string[]) => local('git', [...RAW, ...args], tree.project, signal);
    const result = await snapshot(tree.path, signal, tree.base);
    const files = (await git('diff', '--name-only', tree.base, result)).split('\n').filter(Boolean);
    if (files.length) {
      const patch = join(tmpdir(), 'ai-office-patch-' + randomBytes(8).toString('hex'));
      try {
        // `local` recorta la salida larga: el parche se pide directamente a un archivo.
        await git(
          'diff',
          '--binary',
          '--no-ext-diff',
          '--no-textconv',
          '--output=' + patch,
          tree.base,
          result,
        );
        await git('apply', '--whitespace=nowarn', patch).catch((err: Error) => {
          throw new Error(
            'No se pudieron aplicar los cambios: otro paso modificó los mismos archivos. ' +
              'La copia se conserva en ' +
              tree.path +
              '. ' +
              err.message.split('\n')[0],
            { cause: err },
          );
        });
      } finally {
        rmSync(patch, { force: true });
      }
    }
    await git('worktree', 'remove', '--force', tree.path).catch(() => undefined);
    return files.length
      ? `Cambios integrados desde una copia aislada (${files.length} ${files.length === 1 ? 'archivo' : 'archivos'}).`
      : 'La copia aislada no tenía cambios.';
  });
}

/** Ruta estable de la copia de un paso, fuera de la carpeta del proyecto. */
export function treePath(home: string, run: string, step: string) {
  return join(home, 'worktrees', run.slice(0, 8) + '-' + step);
}

export function discardTree(tree: Tree) {
  return serial(tree.project, () =>
    local(
      'git',
      ['worktree', 'remove', '--force', tree.path],
      tree.project,
      AbortSignal.timeout(30000),
    ).catch(() => undefined),
  );
}
