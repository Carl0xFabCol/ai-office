import { relative, isAbsolute } from 'node:path';

/**
 * Resúmenes por reglas fijas, sin IA. Nunca incluyen el contenido de archivos,
 * prompts ni respuestas: solo la herramienta, su objetivo y el resultado en cifras.
 */

export const MAX_SUMMARY = 280;

export function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 1)}…`;
}

type Input = Record<string, unknown>;

/** Comandos habituales de pruebas (JS, Solidity, Python, Rust, Go). */
const TEST_COMMAND =
  /\b(vitest|jest|mocha|pytest|(pnpm|npm|yarn|bun)( run)? test|(forge|hardhat|cargo|go|deno|npx hardhat) test)\b/;

const str = (input: Input, key: string): string | undefined => {
  const value = input[key];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
};

const lineCount = (text: string | undefined): number =>
  text === undefined || text === '' ? 0 : text.split('\n').length;

function shortPath(path: string, cwd: string | undefined): string {
  const normalized = path.replace(/\\/g, '/');
  if (cwd && isAbsolute(normalized)) {
    // En Windows `relative` devuelve barras invertidas: se normalizan también.
    const rel = relative(cwd.replace(/\\/g, '/'), normalized).replace(/\\/g, '/');
    if (rel !== '' && !rel.startsWith('..')) return rel;
  }
  return normalized;
}

/** Primer programa del comando, sin argumentos que puedan llevar datos sensibles. */
function commandHead(command: string): string {
  const tokens = command.trim().split(/\s+/);
  const head: string[] = [];
  for (const token of tokens) {
    if (head.length >= 2 || token.startsWith('-') || /[=/'"$|&;<>]/.test(token)) break;
    head.push(token);
  }
  return head.length > 0 ? head.join(' ') : (tokens[0] ?? '');
}

export function summarizeTool(toolName: string, input: Input, cwd?: string): string {
  const file = str(input, 'file_path') ?? str(input, 'notebook_path');
  switch (toolName) {
    case 'Read':
      return clip(`Read ${file ? shortPath(file, cwd) : ''}`, MAX_SUMMARY);
    case 'Write':
      return clip(
        `Write ${file ? shortPath(file, cwd) : ''} (${lineCount(str(input, 'content'))} líneas)`,
        MAX_SUMMARY,
      );
    case 'Edit':
    case 'MultiEdit': {
      const added = lineCount(str(input, 'new_string'));
      const removed = lineCount(str(input, 'old_string'));
      const delta = toolName === 'Edit' ? ` +${added} −${removed}` : '';
      return clip(`${toolName} ${file ? shortPath(file, cwd) : ''}${delta}`, MAX_SUMMARY);
    }
    case 'NotebookEdit':
      return clip(`NotebookEdit ${file ? shortPath(file, cwd) : ''}`, MAX_SUMMARY);
    case 'Bash':
    case 'PowerShell': {
      const description = str(input, 'description');
      const command = str(input, 'command');
      const what = description ?? (command ? commandHead(command) : '');
      // Marca las ejecuciones de pruebas para que el pipeline las reconozca.
      const tests = command !== undefined && TEST_COMMAND.test(command) ? ' (pruebas)' : '';
      return clip(`${toolName}${tests}: ${what}`, MAX_SUMMARY);
    }
    case 'Grep': {
      const pattern = str(input, 'pattern') ?? '';
      const path = str(input, 'path');
      return clip(
        `Grep "${clip(pattern, 40)}"${path ? ` en ${shortPath(path, cwd)}` : ''}`,
        MAX_SUMMARY,
      );
    }
    case 'Glob':
      return clip(`Glob ${clip(str(input, 'pattern') ?? '', 60)}`, MAX_SUMMARY);
    case 'Agent':
    case 'Task': {
      const type = str(input, 'subagent_type') ?? 'subagente';
      const description = str(input, 'description');
      return clip(`Lanza ${type}${description ? `: ${description}` : ''}`, 120);
    }
    case 'WebFetch': {
      const url = str(input, 'url');
      let host = '';
      if (url) {
        try {
          host = new URL(url).hostname;
        } catch {
          host = '';
        }
      }
      return clip(`WebFetch ${host}`, MAX_SUMMARY);
    }
    case 'WebSearch':
      return clip(`WebSearch "${clip(str(input, 'query') ?? '', 60)}"`, MAX_SUMMARY);
    case 'TaskCreate':
    case 'TaskUpdate':
    case 'TodoWrite':
      return toolName;
    default: {
      const mcp = /^mcp__(.+?)__(.+)$/.exec(toolName);
      if (mcp) return clip(`MCP ${mcp[1]}: ${mcp[2]}`, MAX_SUMMARY);
      return clip(toolName, MAX_SUMMARY);
    }
  }
}

/** Para fallos de Bash/PowerShell se conserva solo el código de salida. */
export function summarizeFailure(error: unknown, isInterrupt: boolean): string {
  if (isInterrupt) return 'interrumpida';
  if (typeof error === 'string') {
    const exit = /^Exit code (\d+)/.exec(error);
    if (exit) return `falló (código ${exit[1]})`;
  }
  return 'falló';
}
