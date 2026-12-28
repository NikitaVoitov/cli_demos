import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync, renameSync, statSync } from "node:fs";
import path from "node:path";
import { HOME } from "./config.ts";

const file = path.join(HOME, "logs", "calls.jsonl");
const MAX_BYTES = 1_000_000;

export interface CallRecord {
  tool: string;
  from: "claude" | "wizard";
  workshop?: string;
  /** Names only. Values can hold tokens, searches, and data. */
  args: string[];
  ok: boolean;
  ms: number;
  chars: number;
  error?: string;
}

/** One line per tool call in the workshop folder. Keeps the current file and the one before it. */
export function logCall(record: CallRecord) {
  try {
    mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    if ((statSync(file, { throwIfNoEntry: false })?.size ?? 0) > MAX_BYTES) renameSync(file, `${file}.1`);
    appendFileSync(file, `${JSON.stringify({ time: new Date().toISOString(), id: randomUUID(), ...record })}\n`, { mode: 0o600 });
  } catch (error: any) {
    console.error("call log:", error.message);
  }
}
