import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { openDb } from '../src/db/client.js';
import { keyringStore, memoryStore } from '../src/secrets.js';

/** Llavero falso con la misma forma que `@napi-rs/keyring`. */
function fakeKeyring() {
  const vault = new Map<string, string>();
  class Entry {
    constructor(
      private service: string,
      private account: string,
    ) {}
    private get id() {
      return this.service + '/' + this.account;
    }
    getPassword() {
      return vault.get(this.id) ?? null;
    }
    setPassword(value: string) {
      vault.set(this.id, value);
    }
    deletePassword() {
      return vault.delete(this.id);
    }
  }
  return { vault, load: () => Entry };
}

describe('Llavero de claves', () => {
  it('guarda, lista y borra claves en el llavero', () => {
    const { vault, load } = fakeKeyring();
    const store = keyringStore('Prueba', load);
    expect(store.persistent).toBe(true);
    store.set('gemini', 'g1');
    store.set('openrouter', 'o1');
    store.set('gemini', 'g2');
    expect(store.names()).toEqual(['gemini', 'openrouter']);
    expect(store.get('gemini')).toBe('g2');
    store.delete('gemini');
    expect(store.names()).toEqual(['openrouter']);
    expect([...vault.keys()].some((k) => k.includes('gemini'))).toBe(false);
    // El índice nunca contiene valores.
    expect(vault.get('Prueba/indice')).toBe('["openrouter"]');
  });
  it('vuelve a la memoria si no hay módulo nativo', () => {
    expect(keyringStore('Prueba', () => undefined).persistent).toBe(false);
  });
  it('recupera las claves guardadas al arrancar el servicio', async () => {
    const home = mkdtempSync(join(tmpdir(), 'ai-office-secretos-'));
    const opened = openDb(join(home, 'db.sqlite'));
    const { load } = fakeKeyring();
    const secrets = keyringStore('Prueba', load);
    secrets.set('gemini', 'clave-guardada');
    secrets.set('desconocido', 'x');
    const token = 'b'.repeat(64);
    const app = buildApp({ db: opened.db, home, token, secrets });
    try {
      const headers = { host: 'localhost', authorization: 'Bearer ' + token };
      const info = await app.inject({ url: '/api/factory/key', headers });
      expect(info.json()).toEqual({ keys: ['gemini'], stored: true });
      expect(info.body).not.toContain('clave-guardada');
      await app.inject({
        method: 'POST',
        url: '/api/factory/key',
        headers,
        payload: { engine: 'gemini', key: '' },
      });
      expect(secrets.names()).toEqual(['desconocido']);
    } finally {
      await app.close();
      opened.close();
      rmSync(home, { recursive: true, force: true });
    }
  });
  it('la memoria no persiste', () => {
    const store = memoryStore();
    store.set('a', '1');
    expect(store.persistent).toBe(false);
    expect(store.names()).toEqual(['a']);
  });
});
