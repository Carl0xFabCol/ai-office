import { describe, expect, it } from 'vitest';
import { summarizeFailure, summarizeTool } from '../src/adapters/claude-code/summarize.js';

const cwd = '/Users/dev/app';

describe('summarizeTool', () => {
  it('muestra rutas relativas al proyecto', () => {
    expect(summarizeTool('Read', { file_path: '/Users/dev/app/src/a.ts' }, cwd)).toBe(
      'Read src/a.ts',
    );
  });

  it('cuenta líneas en Edit y Write sin incluir el contenido', () => {
    const edit = summarizeTool(
      'Edit',
      { file_path: '/Users/dev/app/a.sol', old_string: 'secreto', new_string: 'x\ny' },
      cwd,
    );
    expect(edit).toBe('Edit a.sol +2 −1');
    expect(edit).not.toContain('secreto');
    expect(summarizeTool('Write', { file_path: '/tmp/b.md', content: 'a\nb\nc' }, cwd)).toBe(
      'Write /tmp/b.md (3 líneas)',
    );
  });

  it('usa la descripción de Bash o solo el programa, nunca los argumentos', () => {
    expect(summarizeTool('Bash', { command: 'ls -la', description: 'Listar archivos' })).toBe(
      'Bash: Listar archivos',
    );
    const summary = summarizeTool('Bash', { command: 'curl -H "Authorization: Bearer abc" x.com' });
    expect(summary).toBe('Bash: curl');
    expect(summarizeTool('Bash', { command: 'git commit -m "msg"' })).toBe('Bash: git commit');
  });

  it('marca las ejecuciones de pruebas', () => {
    expect(summarizeTool('Bash', { command: 'npm test', description: 'Ejecutar tests' })).toBe(
      'Bash (pruebas): Ejecutar tests',
    );
    expect(summarizeTool('PowerShell', { command: 'pnpm run test -- --run' })).toBe(
      'PowerShell (pruebas): pnpm run',
    );
    expect(summarizeTool('Bash', { command: 'forge test --match-test claimRewards' })).toBe(
      'Bash (pruebas): forge test',
    );
    expect(summarizeTool('Bash', { command: 'git status' })).toBe('Bash: git status');
  });

  it('resume Grep, Agent, WebFetch y herramientas MCP', () => {
    expect(
      summarizeTool('Grep', { pattern: 'onlyOwner', path: '/Users/dev/app/contracts' }, cwd),
    ).toBe('Grep "onlyOwner" en contracts');
    expect(summarizeTool('Agent', { subagent_type: 'Explore', description: 'Buscar ABI' })).toBe(
      'Lanza Explore: Buscar ABI',
    );
    expect(summarizeTool('WebFetch', { url: 'https://docs.example.com/a?token=1' })).toBe(
      'WebFetch docs.example.com',
    );
    expect(summarizeTool('mcp__github__create_issue', {})).toBe('MCP github: create_issue');
  });

  it('nunca supera 280 caracteres', () => {
    expect(
      summarizeTool('Read', { file_path: `/x/${'a'.repeat(500)}` }).length,
    ).toBeLessThanOrEqual(280);
  });
});

describe('summarizeFailure', () => {
  it('conserva solo el código de salida', () => {
    expect(summarizeFailure('Exit code 2\nsalida privada', false)).toBe('falló (código 2)');
    expect(summarizeFailure('algo raro', false)).toBe('falló');
    expect(summarizeFailure('Exit code 1', true)).toBe('interrumpida');
  });
});
