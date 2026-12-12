import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { isAuthorized, loadOrCreateToken } from '../src/token.js';

describe('loadConfig', () => {
  it('escucha solo en localhost por defecto', () => {
    expect(loadConfig({ AI_OFFICE_HOME: '/tmp/x' })).toMatchObject({
      host: '127.0.0.1',
      port: 4100,
      dbPath: join('/tmp/x', 'ai-office.sqlite'),
    });
  });

  it('rechaza puertos inválidos', () => {
    expect(() => loadConfig({ AI_OFFICE_PORT: 'abc' })).toThrow();
  });
});

describe('token', () => {
  it('se crea una vez, con permisos 600, y se reutiliza', () => {
    const home = mkdtempSync(join(tmpdir(), 'aio-'));
    const token = loadOrCreateToken(home);
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(loadOrCreateToken(home)).toBe(token);
    expect(readFileSync(join(home, 'token'), 'utf8').trim()).toBe(token);
    // Windows no tiene permisos POSIX: allí el archivo queda en la carpeta del usuario.
    if (process.platform !== 'win32') {
      expect(statSync(join(home, 'token')).mode & 0o777).toBe(0o600);
    }
  });

  it('compara la cabecera Authorization', () => {
    expect(isAuthorized(`Bearer ${'a'.repeat(64)}`, 'a'.repeat(64))).toBe(true);
    expect(isAuthorized('Bearer corto', 'a'.repeat(64))).toBe(false);
    expect(isAuthorized(undefined, 'a'.repeat(64))).toBe(false);
  });
});
