import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { openDb } from '../src/db/client.js';

const MIGRATIONS = join(import.meta.dirname, '..', 'drizzle');
const journal = JSON.parse(readFileSync(join(MIGRATIONS, 'meta', '_journal.json'), 'utf8')) as {
  entries: { tag: string; when: number }[];
};
const sql = (tag: string) =>
  readFileSync(join(MIGRATIONS, `${tag}.sql`), 'utf8')
    .split('--> statement-breakpoint')
    .filter((s) => s.trim());

const SAME_PHASES = sql('0001_roles_pipeline').find((s) =>
  s.includes('TABLE IF NOT EXISTS `phases`'),
)!;
const OTHER_PHASES = 'CREATE TABLE `phases` (`id` text PRIMARY KEY, `nombre` text NOT NULL)';

/** Base con la migración 0000 registrada, como la dejaba la fase 2. */
function baseWith0000(extra: (db: Database.Database) => void, appliedWhen?: number): string {
  const path = join(mkdtempSync(join(tmpdir(), 'aio-mig-')), 'db.sqlite');
  const db = new Database(path);
  for (const statement of sql('0000_inicial')) db.exec(statement);
  db.exec(
    'CREATE TABLE "__drizzle_migrations" (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)',
  );
  db.prepare('INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)').run(
    'h0',
    journal.entries[0]!.when,
  );
  if (appliedWhen !== undefined) {
    db.prepare('INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)').run(
      'h-antigua',
      appliedWhen,
    );
  }
  extra(db);
  db.close();
  return path;
}

const tables = (path: string) =>
  (
    new Database(path, { readonly: true })
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all() as { name: string }[]
  ).map((t) => t.name);

describe('migraciones sobre bases ya existentes', () => {
  it('arranca si phases ya existe con el mismo esquema y conserva sus filas', () => {
    const path = baseWith0000((db) => {
      db.exec(SAME_PHASES);
      db.prepare(
        "INSERT INTO phases VALUES ('local','ph_1','/p',0,'Fase','','[]','active',NULL,NULL,NULL,NULL)",
      ).run();
    });
    const opened = openDb(path);
    expect(opened.repaired).toEqual({ kept: ['phases'], renamed: [] });
    opened.close();
    const db = new Database(path, { readonly: true });
    expect(db.prepare('SELECT count(*) AS n FROM phases').get()).toEqual({ n: 1 });
    expect(tables(path)).toContain('roles');
    db.close();
  });

  it('renombra una phases con otro esquema y crea la nueva', () => {
    const path = baseWith0000((db) => {
      db.exec(OTHER_PHASES);
      db.exec('CREATE INDEX `phases_project_order` ON `phases` (`nombre`)');
      db.prepare("INSERT INTO phases VALUES ('x', 'antigua')").run();
    });
    const opened = openDb(path);
    expect(opened.repaired.kept).toEqual([]);
    const [renamed] = opened.repaired.renamed;
    expect(renamed?.table).toBe('phases');
    expect(renamed?.to).toMatch(/^phases_old_\d{14}$/);
    opened.close();

    const db = new Database(path, { readonly: true });
    expect(db.prepare(`SELECT nombre FROM \`${renamed!.to}\``).all()).toEqual([
      { nombre: 'antigua' },
    ]);
    expect(db.prepare('SELECT count(*) AS n FROM phases').get()).toEqual({ n: 0 });
    const index = db
      .prepare("SELECT tbl_name FROM sqlite_master WHERE name = 'phases_project_order'")
      .get();
    expect(index).toEqual({ tbl_name: 'phases' });
    db.close();
  });

  it('reproduce la base real: una versión anterior de la 0001 ya aplicada', () => {
    const old0001 = journal.entries[1]!.when - 124_929;
    const path = baseWith0000((db) => {
      for (const statement of sql('0001_roles_pipeline')) {
        if (!statement.includes('events_project_ts')) db.exec(statement);
      }
    }, old0001);
    const opened = openDb(path);
    expect(opened.repaired).toEqual({ kept: ['phases', 'roles'], renamed: [] });
    opened.close();
    const db = new Database(path, { readonly: true });
    const index = db
      .prepare("SELECT name FROM sqlite_master WHERE name = 'events_project_ts'")
      .get();
    expect(index).toEqual({ name: 'events_project_ts' });
    db.close();
    // Una segunda apertura ya no tiene nada pendiente.
    expect(openDb(path).repaired).toEqual({ kept: [], renamed: [] });
  });

  it('una base nueva no necesita reparación', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'aio-mig-')), 'db.sqlite');
    const opened = openDb(path);
    expect(opened.repaired).toEqual({ kept: [], renamed: [] });
    opened.close();
    expect(tables(path)).toEqual(expect.arrayContaining(['events', 'phases', 'roles']));
  });
});
