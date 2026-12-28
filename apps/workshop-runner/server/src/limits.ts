/** Refuses calls beyond `max` in any 60 seconds. */
export function perMinute(max: number, what: string) {
  let times: number[] = [];
  return () => {
    const now = Date.now();
    times = times.filter((t) => now - t < 60_000);
    if (times.length >= max) {
      const wait = Math.ceil((60_000 - (now - times[0])) / 1000);
      throw new Error(`The limit is ${max} ${what} a minute. Try again in ${wait} seconds.`);
    }
    times.push(now);
  };
}

/** Runs at most `running` at once and lets `waiting` more queue. */
export function atOnce(running: number, waiting: number, what: string) {
  let active = 0;
  const queue: (() => void)[] = [];
  return async <T>(run: () => Promise<T>): Promise<T> => {
    if (active >= running) {
      if (queue.length >= waiting) throw new Error(`Too many ${what} at once. Wait for the running ones, then send fewer.`);
      await new Promise<void>((go) => queue.push(go));
    } else active++;
    try {
      return await run();
    } finally {
      // The next one takes over this place.
      const next = queue.shift();
      if (next) next();
      else active--;
    }
  };
}

export const DEFAULT_ROWS = 200;
export const MAX_ROWS = 1000;
/** About 10,000 tokens. */
const MAX_CHARS = 40_000;

/** Keeps a search result small enough for the conversation, and says what was left out. */
export function fitResult(text: string): string {
  if (text.length <= MAX_CHARS) return text;
  const hint = "Aggregate or filter in SPL to get a complete, smaller answer.";
  try {
    const value = JSON.parse(text);
    const rows: unknown[] = value.results;
    if (Array.isArray(rows)) {
      let size = JSON.stringify({ ...value, results: [] }).length + 200;
      let keep = 0;
      while (keep < rows.length && size + JSON.stringify(rows[keep]).length + 1 <= MAX_CHARS) size += JSON.stringify(rows[keep++]).length + 1;
      return JSON.stringify({ ...value, results: rows.slice(0, keep), truncated: true, note: `Showing the first ${keep} of ${rows.length} rows. ${hint}` });
    }
  } catch {
    // Not JSON: cut the text.
  }
  return `${text.slice(0, MAX_CHARS)}\n[Cut at ${MAX_CHARS} of ${text.length} characters. ${hint}]`;
}
