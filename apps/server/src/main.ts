import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveClaudeExecutable } from './adapters/claude-code/executable.js';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { openDb } from './db/client.js';
import { findWebDir } from './static.js';
import { keyringStore, memoryStore } from './secrets.js';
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
  port: config.port,
  home: config.home,
  dbPath: config.dbPath,
  claudePath: resolveClaudeExecutable(config.claudePath),
  // AI_OFFICE_KEYRING=off mantiene las claves solo en memoria.
  secrets: process.env.AI_OFFICE_KEYRING === 'off' ? memoryStore() : keyringStore(),
  // En desarrollo (src/) o compilado (dist/) la interfaz está en apps/web/dist.
  webDir: findWebDir([
    config.webDir,
    join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'web', 'dist'),
  ]),
});

app.addHook('onClose', async () => close());
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    // Si algo retrasa el cierre (una sesión abierta, un WebSocket), se sale igualmente:
    // `node --watch` espera a que termine este proceso para arrancar el nuevo.
    setTimeout(() => process.exit(0), 3000).unref();
    void app.close().then(() => process.exit(0));
  });
}

// La app de escritorio pasa su PID: si se cierra de golpe, el servicio no se queda huérfano.
const parentPid = Number(process.env.AI_OFFICE_PARENT_PID);
if (Number.isInteger(parentPid) && parentPid > 0) {
  setInterval(() => {
    try {
      process.kill(parentPid, 0);
    } catch {
      app.log.info('La app de escritorio se ha cerrado: se detiene el servicio');
      setTimeout(() => process.exit(0), 3000).unref();
      void app.close().then(() => process.exit(0));
    }
  }, 2000).unref();
}

try {
  await app.listen({ host: config.host, port: config.port });
  app.log.info(`Base de datos: ${config.dbPath}`);
  for (const { table, to } of repaired.renamed) {
    app.log.warn(`La tabla ${table} tenía otro esquema: se ha conservado como ${to}`);
  }
} catch (error) {
  if ((error as NodeJS.ErrnoException).code === 'EADDRINUSE') {
    app.log.error(
      `El puerto ${config.port} ya está en uso: probablemente hay otro AI Office abierto. ` +
        'Ciérralo o elige otro puerto con AI_OFFICE_PORT.',
    );
  } else {
    app.log.error(error, 'No se ha podido arrancar el servicio');
  }
  process.exit(1);
}

// Un fallo suelto (una sesión del Agent SDK, una lectura del historial) no debe tumbar el
// servicio entero: se registra y se sigue atendiendo a la interfaz y a los hooks.
process.on('unhandledRejection', (reason) => {
  app.log.error({ err: reason }, 'Promesa rechazada sin gestionar');
});
