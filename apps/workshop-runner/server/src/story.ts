import type { WorkshopData, WorkshopManifest } from "../../shared/types.ts";
import type { WorkshopState } from "./store.ts";

const DAY = 86_400_000;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const dayMs = (day: string) => Date.parse(`${day}T00:00:00Z`);

/** The day the story ends when it is loaded now: yesterday (UTC), early enough that no event is in the future. */
export const anchorDay = (data: WorkshopData, now = Date.now()) => isoDay(now - data.time.anchor.marginHours * 3_600_000 - DAY);

/** Whole days between the loaded story and one loaded now. */
export const storyAge = (data: WorkshopData, end: string) => Math.round((dayMs(anchorDay(data)) - dayMs(end)) / DAY);

function vars(manifest: WorkshopManifest, state: WorkshopState): Record<string, string> {
  const { data } = manifest;
  if (!data) return {};
  const end = dayMs(state.data?.end ?? anchorDay(data));
  return Object.fromEntries(
    Object.entries(data.vars).map(([name, v]) => {
      const day = new Date(end + v.offsetDays * DAY);
      return [name, v.format === "yyyy-MM-dd" ? isoDay(day.getTime()) : `${MONTHS[day.getUTCMonth()]} ${day.getUTCDate()}`];
    }),
  );
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Fills in the story's dates and the index and object names this visitor's workshop uses. */
export function renderer(manifest: WorkshopManifest, state: WorkshopState) {
  const values = vars(manifest, state);
  const names = [...(manifest.data?.indexes ?? []), ...manifest.writes.map((w) => w.name)];
  const pattern = names.length ? new RegExp(`(?<![\\w-])(${names.map(escape).join("|")})(?![\\w-])`, "g") : undefined;
  const wildcard = manifest.data?.indexPattern;
  return (text: string) => {
    let out = text.replace(/__([A-Z][A-Z_]*[A-Z])__/g, (all, name) => values[name] ?? all);
    if (state.suffix) {
      if (pattern) out = out.replace(pattern, `$1${state.suffix}`);
      if (wildcard) out = out.replaceAll(wildcard, `${wildcard}${state.suffix}`);
    }
    return out;
  };
}

/** The manifest as this visitor reads it. */
export function renderManifest(manifest: WorkshopManifest, state: WorkshopState): WorkshopManifest {
  const render = renderer(manifest, state);
  const deep = (value: unknown): any =>
    typeof value === "string"
      ? render(value)
      : Array.isArray(value)
        ? value.map(deep)
        : value && typeof value === "object"
          ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, k === "chapter" || k === "reference" ? v : deep(v)]))
          : value;
  return { ...manifest, overview: deep(manifest.overview), steps: deep(manifest.steps), completion: deep(manifest.completion) };
}

/** Moves one event by whole days. The clock time and UTC offset stay as written. */
export function shiftEvent(event: Record<string, unknown>, data: WorkshopData, days: number): { time: number; event: Record<string, unknown> } {
  const shift = (day: string) => isoDay(dayMs(day) + days * DAY);
  const raw = String(event[data.time.field]);
  const match = /^(\d{4}-\d\d-\d\d)([ T])(\d\d:\d\d:\d\d(?:\.\d+)?) ?([+-]\d\d):?(\d\d)$/.exec(raw);
  if (!match) throw new Error(`Unexpected time "${raw}" in the workshop data.`);
  const [, day, , clock, hours, minutes] = match;
  const moved = { ...event, [data.time.field]: raw.replace(day, shift(day)) };
  for (const field of data.time.dateFields ?? []) if (typeof event[field] === "string") moved[field] = shift(event[field] as string);
  return { time: Date.parse(`${shift(day)}T${clock}${hours}:${minutes}`) / 1000, event: moved };
}
