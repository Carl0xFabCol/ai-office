import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { repairBeforeMigrate, type RepairResult } from './repair.js';
import * as schema from './schema.js';

export type Db = BetterSQLite3Database<typeof schema>;

export interface OpenedDb {
  db: Db;
  close: () => void;
  /** Tablas que había que conservar o renombrar antes de migrar. */
  repaired: RepairResult;
}

const here = dirname(fileURLToPath(import.meta.url));
// En desarrollo este archivo está en src/db; en el bundle, en dist.
const DEFAULT_MIGRATIONS =
  [join(here, '..', '..', 'drizzle'), join(here, 'drizzle')].find((dir) =>
    existsSync(join(dir, 'meta', '_journal.json')),
  ) ?? join(here, '..', '..', 'drizzle');

/** Abre la base de datos y aplica las migraciones pendientes. `:memory:` para tests. */
export function openDb(path: string, migrationsFolder = DEFAULT_MIGRATIONS): OpenedDb {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const sqlite = new Database(path);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  const db = drizzle(sqlite, { schema });
  const repaired = repairBeforeMigrate(sqlite, migrationsFolder);
  migrate(db, { migrationsFolder });
  return { db, close: () => sqlite.close(), repaired };
}
