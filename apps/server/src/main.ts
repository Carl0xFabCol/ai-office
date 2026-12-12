import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { openDb } from './db/client.js';
import { loadOrCreateToken } from './token.js';

const config = loadConfig();
const token = loadOrCreateToken(config.home);
const { db, close, repaired } = openDb(config.dbPath);
const app = buildApp({
  db,
  token,
  workspace: config.workspace,
  logger: true,
  claudeDir: config.claudeDir,
  projectsRoot: config.projectsRoot,
});

app.addHook('onClose', async () => close());
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => void app.close().then(() => process.exit(0)));
}

try {
  await app.listen({ host: config.host, port: config.port });
  app.log.info(`Base de datos: ${config.dbPath}`);
  for (const { table, to } of repaired.renamed) {
    app.log.warn(`La tabla ${table} tenía otro esquema: se ha conservado como ${to}`);
  }
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
