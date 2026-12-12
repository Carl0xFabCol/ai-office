import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import type { FastifyInstance } from 'fastify';

/**
 * Sirve la interfaz compilada (`apps/web/dist`) desde el propio servicio. Así la app de
 * escritorio y el navegador cargan el panel desde `http://127.0.0.1:<puerto>/`, con el
 * mismo origen que la API y el canal en vivo.
 */

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
};

const API_PREFIXES = ['/api/', '/hooks', '/v1/', '/health'];

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/** Carpeta de la interfaz: `AI_OFFICE_WEB_DIR` o `apps/web/dist` junto al código. */
export function findWebDir(candidates: (string | undefined)[]): string | null {
  for (const dir of candidates) {
    if (dir && existsSync(join(dir, 'index.html'))) return resolve(dir);
  }
  return null;
}

export function registerStatic(app: FastifyInstance, webDir: string | null): void {
  app.setNotFoundHandler((request, reply) => {
    const url = (request.url.split('?')[0] ?? '/').replace(/\/+/g, '/');
    if (
      !webDir ||
      (request.method !== 'GET' && request.method !== 'HEAD') ||
      API_PREFIXES.some((p) => url === p.replace(/\/$/, '') || url.startsWith(p))
    ) {
      return reply.code(404).send({ error: 'No encontrado' });
    }
    let path: string;
    try {
      path = normalize(join(webDir, decodeURIComponent(url)));
    } catch {
      return reply.code(400).send({ error: 'Ruta no válida' });
    }
    // Nada fuera de la carpeta de la interfaz.
    if (path !== webDir && !path.startsWith(webDir + sep)) {
      return reply.code(404).send({ error: 'No encontrado' });
    }
    const file = isFile(path) ? path : join(webDir, 'index.html');
    const ext = extname(file);
    reply.header('content-type', TYPES[ext] ?? 'application/octet-stream');
    // Los archivos de `assets/` llevan un hash en el nombre: se pueden guardar en caché.
    reply.header(
      'cache-control',
      file.includes(`${sep}assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
    );
    return reply.send(readFileSync(file));
  });
}
