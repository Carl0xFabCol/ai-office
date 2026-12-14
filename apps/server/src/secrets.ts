import { createRequire } from 'node:module';

/**
 * Almacén de claves de API. En el equipo del usuario es el llavero del sistema
 * (Administrador de credenciales en Windows); en las pruebas, la memoria.
 * SQLite nunca guarda claves.
 */
export interface SecretStore {
  /** true si las claves sobreviven a un reinicio del servicio. */
  readonly persistent: boolean;
  get(name: string): string | undefined;
  set(name: string, value: string): void;
  delete(name: string): void;
  names(): string[];
}

export function memoryStore(): SecretStore {
  const values = new Map<string, string>();
  return {
    persistent: false,
    get: (name) => values.get(name),
    set: (name, value) => void values.set(name, value),
    delete: (name) => void values.delete(name),
    names: () => [...values.keys()],
  };
}

interface KeyringEntry {
  getPassword(): string | null | undefined;
  setPassword(value: string): void;
  deletePassword(): boolean | void;
}
type EntryClass = new (service: string, account: string) => KeyringEntry;

const INDEX = 'indice';

/**
 * Llavero del sistema con `@napi-rs/keyring`. El llavero no permite listar entradas,
 * así que se guarda aparte la lista de nombres (sin valores). Si el módulo nativo no
 * está disponible, se vuelve a la memoria.
 */
export function keyringStore(service = 'AI Office', load = loadEntry): SecretStore {
  const Entry = load();
  if (!Entry) return memoryStore();
  const entry = (account: string) => new Entry(service, account);
  const read = (account: string) => {
    try {
      return entry(account).getPassword() ?? undefined;
    } catch {
      return undefined;
    }
  };
  const index = (): string[] => {
    try {
      const parsed: unknown = JSON.parse(read(INDEX) ?? '[]');
      return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
    } catch {
      return [];
    }
  };
  const saveIndex = (names: string[]) => entry(INDEX).setPassword(JSON.stringify(names));
  return {
    persistent: true,
    get: (name) => read('clave:' + name),
    set(name, value) {
      entry('clave:' + name).setPassword(value);
      if (!index().includes(name)) saveIndex([...index(), name]);
    },
    delete(name) {
      try {
        entry('clave:' + name).deletePassword();
      } catch {
        // Ya no existía.
      }
      saveIndex(index().filter((n) => n !== name));
    },
    names: index,
  };
}

function loadEntry(): EntryClass | undefined {
  try {
    const mod = createRequire(import.meta.url)('@napi-rs/keyring') as { Entry: EntryClass };
    return mod.Entry;
  } catch {
    return undefined;
  }
}
