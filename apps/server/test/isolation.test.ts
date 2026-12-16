import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { discardTree, integrate, isRepository, openTree, treePath } from '../src/isolation.js';

let root: string, repo: string;
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const signal = () => AbortSignal.timeout(30000);
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ai-office-copias-'));
  repo = join(root, 'proyecto');
  git(root, 'init', '-q', '-b', 'main', repo);
  git(repo, 'config', 'user.email', 'p@localhost');
  git(repo, 'config', 'user.name', 'Prueba');
  writeFileSync(join(repo, 'a.txt'), 'uno\ndos\ntres\n');
  writeFileSync(join(repo, '.gitignore'), 'ignorado.txt\n');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'base');
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('Copias aisladas', { timeout: 30000 }, () => {
  it('parten del estado actual sin commits y aplican los cambios al terminar', async () => {
    expect(isRepository(repo)).toBe(true);
    expect(isRepository(root)).toBe(false);
    writeFileSync(join(repo, 'pendiente.txt'), 'sin commit\n');
    writeFileSync(join(repo, 'ignorado.txt'), 'local\n');
    const head = git(repo, 'rev-parse', 'HEAD');
    const tree = await openTree(repo, treePath(root, 'abcdef123456', 'paso'), signal());
    expect(readFileSync(join(tree.path, 'pendiente.txt'), 'utf8')).toBe('sin commit\n');
    expect(existsSync(join(tree.path, 'ignorado.txt'))).toBe(false);
    writeFileSync(join(tree.path, 'nuevo.txt'), 'hecho por el agente\n');
    writeFileSync(join(tree.path, 'a.txt'), 'uno\nDOS\ntres\n');
    expect(await integrate(tree, signal())).toContain('2 archivos');
    expect(readFileSync(join(repo, 'nuevo.txt'), 'utf8')).toBe('hecho por el agente\n');
    expect(readFileSync(join(repo, 'a.txt'), 'utf8')).toBe('uno\nDOS\ntres\n');
    // Ni commits, ni ramas, ni cambios en el índice del proyecto.
    expect(git(repo, 'rev-parse', 'HEAD')).toBe(head);
    expect(git(repo, 'branch', '--format=%(refname:short)')).toBe('main');
    expect(git(repo, 'diff', '--cached', '--name-only')).toBe('');
    expect(existsSync(tree.path)).toBe(false);
  });
  it('integra dos copias en paralelo y conserva la que entra en conflicto', async () => {
    const [first, second, third] = await Promise.all(
      ['uno', 'dos', 'tres'].map((s) => openTree(repo, treePath(root, 'run00000', s), signal())),
    );
    writeFileSync(join(first!.path, 'b.txt'), 'b\n');
    writeFileSync(join(second!.path, 'a.txt'), 'UNO\ndos\ntres\n');
    writeFileSync(join(third!.path, 'a.txt'), 'uno (otra versión)\ndos\ntres\n');
    await Promise.all([integrate(first!, signal()), integrate(second!, signal())]);
    expect(readFileSync(join(repo, 'b.txt'), 'utf8')).toBe('b\n');
    expect(readFileSync(join(repo, 'a.txt'), 'utf8')).toBe('UNO\ndos\ntres\n');
    await expect(integrate(third!, signal())).rejects.toThrow('mismos archivos');
    expect(readFileSync(join(repo, 'a.txt'), 'utf8')).toBe('UNO\ndos\ntres\n');
    expect(existsSync(third!.path)).toBe(true);
    await discardTree(third!);
    expect(existsSync(third!.path)).toBe(false);
  });
  it('sin cambios no toca el proyecto y admite repositorios sin commits', async () => {
    const tree = await openTree(repo, treePath(root, 'run11111', 'nada'), signal());
    expect(await integrate(tree, signal())).toContain('no tenía cambios');
    const empty = join(root, 'vacio');
    git(root, 'init', '-q', empty);
    writeFileSync(join(empty, 'x.txt'), 'x\n');
    const fresh = await openTree(empty, treePath(root, 'run22222', 'nuevo'), signal());
    writeFileSync(join(fresh.path, 'y.txt'), 'y\n');
    expect(await integrate(fresh, signal())).toContain('1 archivo');
    expect(readFileSync(join(empty, 'y.txt'), 'utf8')).toBe('y\n');
  });
});
