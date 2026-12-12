import { existsSync, mkdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { ROLE_ID, type RoleInput } from '@ai-office/shared';

/**
 * Roles como agentes con nombre de Claude Code: `<proyecto>/.claude/agents/<id>.md`,
 * con frontmatter YAML (name, description, tools, model) y las instrucciones debajo.
 */

export type FileState = 'missing' | 'same' | 'different';

export interface RoleFileStatus {
  id: string;
  path: string;
  state: FileState;
}

export class InvalidProjectError extends Error {}

/** Comillas solo cuando el valor podría confundir al lector YAML. */
function yamlValue(value: string): string {
  const flat = value.replace(/\s+/g, ' ').trim();
  return /^[\w\s.,()áéíóúüñÁÉÍÓÚÜÑ/-]+$/.test(flat) && !/^\d/.test(flat)
    ? flat
    : JSON.stringify(flat);
}

export function roleToMarkdown(role: RoleInput): string {
  const lines = ['---', `name: ${role.id}`, `description: ${yamlValue(role.description)}`];
  if (role.tools !== null && role.tools.length > 0) {
    lines.push(`tools: ${role.tools.map((t) => t.trim()).join(', ')}`);
  }
  if (role.model !== null) lines.push(`model: ${yamlValue(role.model)}`);
  lines.push('---', '', `# ${role.name}`, '');
  const body = role.instructions.trim();
  if (body) lines.push(body, '');
  return lines.join('\n');
}

function unquote(value: string): string {
  const v = value.trim();
  if (v.startsWith('"') && v.endsWith('"')) {
    try {
      return JSON.parse(v) as string;
    } catch {
      return v.slice(1, -1);
    }
  }
  if (v.startsWith("'") && v.endsWith("'")) return v.slice(1, -1).replace(/''/g, "'");
  return v;
}

/** Lee un archivo de agente. Devuelve null si no tiene frontmatter con name y description. */
export function markdownToRole(text: string): RoleInput | null {
  const match = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!match) return null;
  const fields: Record<string, string> = {};
  for (const line of match[1]!.split(/\r?\n/)) {
    const kv = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (kv) fields[kv[1]!] = unquote(kv[2]!);
  }
  const id = fields.name;
  if (!id || !ROLE_ID.test(id) || !fields.description) return null;
  let body = match[2]!.replace(/\r\n/g, '\n').trim();
  let name = id;
  const heading = /^# (.+)\n*/.exec(body);
  if (heading) {
    name = heading[1]!.trim();
    body = body.slice(heading[0].length).trim();
  }
  const tools = fields.tools
    ? fields.tools
        .replace(/^\[|\]$/g, '')
        .split(',')
        .map((t) => unquote(t))
        .filter(Boolean)
    : null;
  return {
    id,
    name,
    description: fields.description,
    tools: tools && tools.length > 0 ? tools : null,
    model: fields.model && fields.model !== 'inherit' ? fields.model : null,
    instructions: body,
  };
}

/** Carpeta de agentes de un proyecto. El proyecto tiene que ser una carpeta absoluta existente. */
export function agentsDir(project: string): string {
  if (!isAbsolute(project) || !existsSync(project) || !statSync(project).isDirectory()) {
    throw new InvalidProjectError(`No es una carpeta de proyecto: ${project}`);
  }
  return join(project, '.claude', 'agents');
}

const fileFor = (project: string, id: string) => join(agentsDir(project), `${id}.md`);

function readIfExists(path: string): string | null {
  return existsSync(path) ? readFileSync(path, 'utf8') : null;
}

export function roleFileStatus(project: string, roles: RoleInput[]): RoleFileStatus[] {
  return roles.map((role) => {
    const path = fileFor(project, role.id);
    const current = readIfExists(path);
    const state: FileState =
      current === null
        ? 'missing'
        : current.replace(/\r\n/g, '\n') === roleToMarkdown(role)
          ? 'same'
          : 'different';
    return { id: role.id, path, state };
  });
}

/** Escribe los archivos de agente que falten o hayan cambiado. Devuelve los escritos. */
export function writeRoleFiles(project: string, roles: RoleInput[]): string[] {
  const dir = agentsDir(project);
  mkdirSync(dir, { recursive: true });
  const written: string[] = [];
  for (const status of roleFileStatus(project, roles)) {
    if (status.state === 'same') continue;
    const role = roles.find((r) => r.id === status.id)!;
    writeFileSync(status.path, roleToMarkdown(role), 'utf8');
    written.push(status.path);
  }
  return written;
}

/** Lee un rol desde el archivo de agente del proyecto, si existe y es válido. */
export function readRoleFile(project: string, id: string): RoleInput | null {
  const text = readIfExists(fileFor(project, id));
  return text === null ? null : markdownToRole(text);
}

/** Borra el archivo de agente de un rol. Devuelve true si existía. */
export function removeRoleFile(project: string, id: string): boolean {
  const path = fileFor(project, id);
  if (!existsSync(path)) return false;
  unlinkSync(path);
  return true;
}
