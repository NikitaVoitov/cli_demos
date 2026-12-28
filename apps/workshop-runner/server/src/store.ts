import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { HOME } from "./config.ts";
import { secrets } from "./secrets.ts";
import type { ActionRecord, Connection, ObjectKind, RowState, SearchRecord, SkillRecord, StepStatus } from "../../shared/types.ts";

export interface WorkshopState {
  rows: Record<string, RowState>;
  steps: StepStatus[];
  current: number;
  begun: boolean;
  /** Added to index and object names when the workshop's own names were taken, e.g. `_w2`. */
  suffix: string;
  /** The last copy that was cleaned up; 1 is the one without a suffix. Its names aren't used again: Splunk can bring a deleted index's old events back when the name returns soon. */
  retired?: number;
  /** What the runner created, and so may delete. */
  created: {
    indexes: string[];
    hecTokens: string[];
    objects: { kind: ObjectKind; name: string; app: string }[];
  };
  /** The loaded story: its last day, and how many batches HEC has accepted. */
  data?: { end: string; sent: number; loaded: boolean };
  guidance?: boolean;
  job?: { kind: "check" | "setup" | "cleanup"; pid: number };
  error?: string;
  unlocked?: boolean;
  searches?: SearchRecord[];
  actions?: ActionRecord[];
  skills?: {
    /** Claude has seen the catalog in this chat. */
    listed?: boolean;
    /** The skills Claude has read in this chat. */
    loaded?: Record<string, Pick<SkillRecord, "summary" | "url">>;
    used?: SkillRecord[];
  };
}

const EMPTY: WorkshopState = {
  rows: {},
  steps: [],
  current: 0,
  begun: false,
  suffix: "",
  created: { indexes: [], hecTokens: [], objects: [] },
};

function read<T>(file: string, fallback: T): T {
  try {
    return { ...structuredClone(fallback), ...JSON.parse(readFileSync(file, "utf8")) };
  } catch (error: any) {
    if (error.code === "ENOENT") return structuredClone(fallback);
    throw new Error(`${file} can't be read: ${error.message}`);
  }
}

function write(file: string, value: unknown) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(`${file}.tmp`, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  renameSync(`${file}.tmp`, file);
}

const stateFile = (id: string) => path.join(HOME, id, "state.json");

function alive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export function loadState(id: string): WorkshopState {
  const state = read(stateFile(id), EMPTY);
  // Claude Desktop was closed while a job ran: nothing is running any more.
  if (state.job && !alive(state.job.pid)) {
    delete state.job;
    for (const row of Object.values(state.rows)) if (row.light === "running") row.light = "pending";
  }
  return state;
}

const MAX_SEARCHES = 60;

/** Keeps a search that worked, once per step and with its latest title, for the wizard's list. Only in the workshop folder on this computer. */
export const recordSearch = (id: string, search: Omit<SearchRecord, "step">) =>
  updateState(id, (state) => {
    const record = { step: state.current, ...search };
    const key = ({ title: _, ...rest }: SearchRecord) => JSON.stringify(rest);
    state.searches = [...(state.searches ?? []).filter((s) => key(s) !== key(record)), record].slice(-MAX_SEARCHES);
  });

export const recordAction = (id: string, action: Omit<ActionRecord, "step">) =>
  updateState(id, (state) => {
    const record = { step: state.current, ...action };
    const same = JSON.stringify(record);
    state.actions = [...(state.actions ?? []).filter((a) => JSON.stringify(a) !== same), record].slice(-MAX_SEARCHES);
  });

/** Reads, changes, and writes in one step, so two chats with the same workshop never overwrite each other. */
export function updateState(id: string, change: (state: WorkshopState) => void): WorkshopState {
  const state = loadState(id);
  change(state);
  write(stateFile(id), state);
  return state;
}

export const resetState = (id: string, retired?: number) => write(stateFile(id), { ...EMPTY, retired });

const connectionFile = (id: string) => path.join(HOME, id, "connection.json");
const settingsFile = path.join(HOME, "settings.json");

/** `last` is the workshop whose connection a new workshop starts from. The other keys are how runner 0.1 saved it. */
type Settings = { last?: string; current?: string } & Partial<Connection>;

/** Each workshop has its own connection, so two chats can use two Splunks. */
export const loadConnection = (id: string) => read<Connection>(connectionFile(id), { deployment: "cloud", values: {}, saved: [] });

export function saveConnection(id: string, connection: Connection) {
  write(connectionFile(id), { ...connection, stamp: randomUUID() });
  write(settingsFile, { last: id } satisfies Settings);
}

export const secretKey = (id: string, key: string) => `${id}:${key}`;

/** Fills in a workshop's connection from the last one the visitor entered, the first time it is opened. */
export async function prefillConnection(id: string) {
  if (existsSync(connectionFile(id))) return;
  const settings = read<Settings>(settingsFile, {});
  const old: Connection | undefined = settings.values ? { deployment: settings.deployment ?? "cloud", values: settings.values, saved: settings.saved ?? [] } : undefined;
  const from = old ?? (settings.last ? loadConnection(settings.last) : undefined);
  if (!from) return;
  const saved: string[] = [];
  const { issued, ...rest } = from;
  for (const key of from.saved) {
    // Cleaning up the other workshop deletes this one, so each workshop gets its own.
    if (key === "mcpToken" && issued) continue;
    const source = old ? key : secretKey(settings.last!, key);
    const value = await secrets.get(source);
    if (value) {
      secrets.set(secretKey(id, key), value);
      saved.push(key);
    }
    if (old) secrets.remove(source);
  }
  saveConnection(id, { ...rest, saved });
}

/** Removes the workshop's Splunk tokens from the keychain. The URLs stay. */
export function forgetTokens(id: string) {
  const connection = loadConnection(id);
  for (const key of connection.saved) secrets.remove(secretKey(id, key));
  saveConnection(id, { ...connection, saved: [], ask: {} });
  updateState(id, (state) => {
    state.rows = {};
    state.unlocked = false;
  });
}
