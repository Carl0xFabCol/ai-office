import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';

/**
 * Reparación previa a las migraciones. Si una migración pendiente crea una tabla que ya
 * existe (por ejemplo, porque una versión anterior de esa migración llegó a aplicarse):
 * - con el mismo esquema, se deja como está y la migración la respeta (`IF NOT EXISTS`);
 * - con otro esquema, se renombra a `<tabla>_old_<marca>` para no perder datos y la
 *   migración crea la tabla de nuevo.
 */

interface JournalEntry {
  idx: number;
  when: number;
  tag: string;
}

export interface RepairResult {
  /** Tablas que ya existían con el esquema esperado. */
  kept: string[];
  /** Tablas renombradas: nombre original y nombre nuevo. */
  renamed: { table: string; to: string }[];
}

const CREATE_TABLE = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?[`"]?(\w+)[`"]?\s*\(/i;

interface Column {
  name: string;
  type: string;
  notnull: number;
  dflt_value: unknown;
  pk: number;
}

function columns(db: Database.Database, table: string): string {
  const rows = db.prepare(`PRAGMA table_info(\`${table}\`)`).all() as Column[];
  return JSON.stringify(
    rows.map((c) => [c.name, c.type.toLowerCase(), c.notnull, c.dflt_value, c.pk]),
  );
}

function tableExists(db: Database.Database, table: string): boolean {
  return (
    db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table) !==
    undefined
  );
}

/** Migraciones del journal posteriores a la última aplicada. */
function pendingMigrations(db: Database.Database, folder: string): JournalEntry[] {
  const journalPath = join(folder, 'meta', '_journal.json');
  if (!existsSync(journalPath)) return [];
  const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: JournalEntry[] };
  if (!tableExists(db, '__drizzle_migrations')) return journal.entries;
  const last = db.prepare('SELECT max(created_at) AS last FROM __drizzle_migrations').get() as {
    last: number | null;
  };
  const applied = Number(last.last ?? 0);
  return journal.entries.filter((e) => e.when > applied);
}

export function repairBeforeMigrate(
  db: Database.Database,
  migrationsFolder: string,
  now: () => Date = () => new Date(),
): RepairResult {
  const result: RepairResult = { kept: [], renamed: [] };
  const pending = pendingMigrations(db, migrationsFolder);
  if (pending.length === 0) return result;

  // Esquema esperado: cada CREATE TABLE pendiente aplicado en una base vacía en memoria.
  const scratch = new Database(':memory:');
  try {
    for (const entry of pending) {
      const file = join(migrationsFolder, `${entry.tag}.sql`);
      if (!existsSync(file)) continue;
      const statements = readFileSync(file, 'utf8').split('--> statement-breakpoint');
      for (const statement of statements) {
        const match = CREATE_TABLE.exec(statement);
        if (!match) continue;
        const table = match[1]!;
        if (!tableExists(db, table)) continue;
        scratch.exec(`DROP TABLE IF EXISTS \`${table}\``);
        scratch.exec(statement);
        if (columns(db, table) === columns(scratch, table)) {
          result.kept.push(table);
          continue;
        }
        const stamp = now().toISOString().replace(/\D/g, '').slice(0, 14);
        const to = `${table}_old_${stamp}`;
        db.transaction(() => {
          // Los índices viajan con la tabla renombrada; se quitan para que la migración
          // pueda crear los suyos con el mismo nombre. Los datos no se tocan.
          const indexes = db
            .prepare(
              "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = ? AND sql IS NOT NULL",
            )
            .all(table) as { name: string }[];
          for (const { name } of indexes) db.exec(`DROP INDEX \`${name}\``);
          db.exec(`ALTER TABLE \`${table}\` RENAME TO \`${to}\``);
        })();
        result.renamed.push({ table, to });
      }
    }
  } finally {
    scratch.close();
  }
  return result;
}
