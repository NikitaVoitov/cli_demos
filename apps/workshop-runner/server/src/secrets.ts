import { createRequire } from "node:module";

const SERVICE = "Splunk Workshop Runner";

export interface Store {
  read(key: string): Promise<string | null>;
  write(key: string, value: string): void;
  delete(key: string): void;
}

function keychain(): Store {
  const { AsyncEntry, Entry } = createRequire(import.meta.url)("@napi-rs/keyring") as typeof import("@napi-rs/keyring");
  return {
    // Asynchronous, because macOS can hold a read for many seconds, and the wizard has to keep showing progress.
    read: async (key) => (await new AsyncEntry(SERVICE, key).getPassword().catch(() => null)) ?? null,
    write: (key, value) => new Entry(SERVICE, key).setPassword(value),
    delete: (key) => {
      try {
        new Entry(SERVICE, key).deletePassword();
      } catch {
        // It was not there.
      }
    },
  };
}

function memory(): Store {
  const values = new Map<string, string>();
  return { read: async (key) => values.get(key) ?? null, write: (key, value) => void values.set(key, value), delete: (key) => void values.delete(key) };
}

/**
 * Keeps what it read, so the keychain is asked once. Claude Desktop runs more than one runner process, and a token can
 * change in another one: `stamp` is the connection's, and a new one means reading again.
 */
export function secretsIn(open: () => Store) {
  const known = new Map<string, { value: string; stamp?: string }>();
  let store: Store | undefined;
  const system = () => (store ??= open());
  return {
    async get(key: string, stamp?: string): Promise<string | null> {
      const have = known.get(key);
      if (have && have.stamp === stamp) return have.value;
      const value = await system().read(key);
      if (value === null) known.delete(key);
      else known.set(key, { value, stamp });
      return value;
    },
    set(key: string, value: string) {
      system().write(key, value);
      known.delete(key);
    },
    remove(key: string) {
      system().delete(key);
      known.delete(key);
    },
  };
}

/** The system keychain. Tests keep secrets in the process only (WORKSHOP_SECRETS=memory). */
export const secrets = secretsIn(() => (process.env.WORKSHOP_SECRETS === "memory" ? memory() : keychain()));
