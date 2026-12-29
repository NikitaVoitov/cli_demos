import { createRequire } from "node:module";

const SERVICE = "Splunk Workshop Runner";

export interface Store {
  read(key: string): Promise<string | null>;
  write(key: string, value: string): void;
  /** Whether it was there. */
  delete(key: string): boolean;
}

/** Windows keeps at most 2,560 bytes in an entry, two for each character, and tokens can be longer. */
const LONGEST = process.platform === "win32" ? 1_280 : Infinity;

/** Keeps a value that is too long for one entry in several: `key`, `key#2`, `key#3`. */
export function inParts(store: Store, longest: number): Store {
  const part = (key: string, n: number) => (n === 1 ? key : `${key}#${n}`);
  const deleteFrom = (key: string, first: number) => {
    let n = first;
    while (store.delete(part(key, n))) n++;
    return n > first;
  };
  return {
    async read(key) {
      let value = await store.read(key);
      // Only a full part can have another one after it.
      for (let n = 2, last = value; last?.length === longest; n++) {
        last = await store.read(part(key, n));
        value += last ?? "";
      }
      return value;
    },
    write(key, value) {
      const count = Math.max(1, Math.ceil(value.length / longest));
      for (let n = 1; n <= count; n++) store.write(part(key, n), count === 1 ? value : value.slice((n - 1) * longest, n * longest));
      // What is left of a longer value.
      if (longest !== Infinity) deleteFrom(key, count + 1);
    },
    delete: (key) => (longest === Infinity ? store.delete(key) : deleteFrom(key, 1)),
  };
}

type Keyring = Pick<typeof import("@napi-rs/keyring"), "AsyncEntry" | "Entry">;

/** A keychain that is locked or refuses access is not the same as one without the token, so it is said. */
function refused(what: string, error: any): never {
  const reason = String(error?.message ?? error).replace(/\.$/, "");
  throw new Error(`This computer's keychain didn't let the extension ${what} (${reason}). Unlock it, allow access if it asks, and try again.`);
}

export function keychain({ AsyncEntry, Entry }: Keyring): Store {
  return {
    // Asynchronous, because macOS can hold a read for many seconds, and the wizard has to keep showing progress.
    read: async (key) => (await new AsyncEntry(SERVICE, key).getPassword().catch((error) => refused("read a token", error))) ?? null,
    write(key, value) {
      try {
        new Entry(SERVICE, key).setPassword(value);
      } catch (error) {
        refused("save a token", error);
      }
    },
    delete(key) {
      try {
        return new Entry(SERVICE, key).deletePassword();
      } catch (error) {
        return refused("delete a token", error);
      }
    },
  };
}

function memory(): Store {
  const values = new Map<string, string>();
  return { read: async (key) => values.get(key) ?? null, write: (key, value) => void values.set(key, value), delete: (key) => values.delete(key) };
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
export const secrets = secretsIn(() => (process.env.WORKSHOP_SECRETS === "memory" ? memory() : inParts(keychain(createRequire(import.meta.url)("@napi-rs/keyring")), LONGEST)));
