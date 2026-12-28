import { rmSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { buildChecklist } from "../../shared/kinds.ts";
import type { WorkshopManifest } from "../../shared/types.ts";
import { actual, compareCounts, counts, Failed, indexNames, loadGuidance, runRow, setRow, workshopCheck } from "./checks.ts";
import { sleep } from "./config.ts";
import { HttpError, splunkMessage, type Reply } from "./http.ts";
import { createHecToken, deleteHecToken, findHecToken, hecName } from "./hec.ts";
import { hubFile } from "./hub.ts";
import { deleteIssued } from "./mcp-token.ts";
import { OBJECTS } from "./objects.ts";
import { secrets } from "./secrets.ts";
import { splunk, type Splunk } from "./splunk.ts";
import { objectsFolder } from "./splunkctl.ts";
import { loadState, resetState, updateState, type WorkshopState } from "./store.ts";
import { anchorDay, dayMs, shiftEvent } from "./story.ts";

const BATCH = 500;
const ok = (reply: Reply) => reply.status >= 200 && reply.status < 300;
const hecSecret = (name: string) => `hec:${name}`;

async function indexExists(s: Splunk, name: string): Promise<boolean> {
  const reply = s.deployment === "cloud" ? await s.acs(`/indexes/${name}`) : await s.rest(`/services/data/indexes/${name}`);
  if (ok(reply)) return true;
  if (reply.status === 404) return false;
  throw new Failed(`Index ${name} can't be read. ${splunkMessage(reply)}`);
}

async function createIndex(s: Splunk, name: string, days: number) {
  const reply =
    s.deployment === "cloud"
      ? await s.acs("/indexes", { name, datatype: "event", searchableDays: days })
      : await s.rest("/services/data/indexes", { name, frozenTimePeriodInSecs: days * 86_400 });
  if (!ok(reply)) throw new Failed(`Splunk refused index ${name}. ${splunkMessage(reply)}`);
}

async function waitFor(what: string, tries: number, ready: () => Promise<boolean>) {
  for (let i = 0; i < tries; i++) {
    if (await ready()) return;
    await sleep(5_000);
  }
  throw new Failed(`${what} is taking longer than expected. Check again in a few minutes.`);
}

/** Creates the token if it isn't there, and keeps its value in the keychain. */
async function hecToken(id: string, s: Splunk, name: string, indexes: string[]) {
  const doing = (detail: string) => setRow(id, "setup:hec", { light: "running", detail });
  doing(`Looking for ${name}`);
  let token = await findHecToken(s, name);
  if (!token) {
    doing(`Creating ${name}`);
    // ACS checks the allowed indexes against live ones, and a new index can take a minute or two to appear there.
    await waitFor("The HEC token", 60, async () => {
      const made = await createHecToken(s, name, indexes);
      if (ok(made)) return true;
      if (s.deployment === "cloud" && /not valid|invalid|not found/i.test(splunkMessage(made)) && made.status < 500) {
        doing("Waiting for Splunk Cloud to accept the new indexes. This can take a few minutes");
        return false;
      }
      throw new Failed(`Splunk refused the HEC token. ${splunkMessage(made)}`);
    });
    updateState(id, (st) => void (st.created.hecTokens = [...new Set([...st.created.hecTokens, name])]));
    doing("Waiting for Splunk to activate the token");
    await waitFor("The HEC token", 60, async () => Boolean((token = await findHecToken(s, name))));
  }
  secrets.set(hecSecret(name), token!);
  return { detail: name };
}

/** Creates the workshop's indexes and waits until Splunk has them all. */
async function makeIndexes(id: string, s: Splunk, names: string[], days: number) {
  const doing = (detail: string) => setRow(id, "setup:indexes", { light: "running", detail });
  for (const [i, name] of names.entries()) {
    doing(`Creating ${name} (${i + 1} of ${names.length})`);
    if (await indexExists(s, name)) continue;
    await createIndex(s, name, days);
    updateState(id, (st) => void (st.created.indexes = [...new Set([...st.created.indexes, name])]));
  }
  for (const [i, name] of names.entries()) {
    doing(`Waiting for Splunk: ${i} of ${names.length} indexes ready. This can take a few minutes`);
    await waitFor(`Index ${name}`, 72, () => indexExists(s, name));
  }
  return { detail: names.join(", ") };
}

/** Every event as a HEC envelope, shifted so the story ends on `end`. The order is the same every time. */
async function storyEvents(manifest: WorkshopManifest, state: WorkshopState, end: string): Promise<string[]> {
  const data = manifest.data!;
  const days = Math.round((dayMs(end) - dayMs(data.time.anchor.from)) / 86_400_000);
  const events: string[] = [];
  for (const file of data.files) {
    const lines = gunzipSync(await hubFile(file)).toString("utf8").split("\n").filter((l) => l.trim());
    if (lines.length !== file.expect) throw new Failed(`${file.source} has ${lines.length} events; the workshop lists ${file.expect}.`);
    for (const line of lines) {
      const { time, event } = shiftEvent(JSON.parse(line), data, days);
      events.push(JSON.stringify({ time, host: data.host, source: file.source, sourcetype: file.sourcetype, index: actual(state, file.index), event }));
    }
  }
  return events;
}

async function sendBatch(s: Splunk, token: string, body: string) {
  let last = "";
  for (let attempt = 0; attempt < 60; attempt++) {
    let reply: Reply | undefined;
    try {
      reply = await s.hec(token, body);
    } catch (error) {
      if (!(error instanceof HttpError) || attempt >= 4) throw error;
      last = error.message;
    }
    if (reply?.status === 200) return;
    if (reply) {
      last = splunkMessage(reply);
      const code = reply.json?.code;
      // A new token or index reaches every indexer within a few minutes: codes 4 (invalid token) and 7 (incorrect index).
      const settling = reply.status === 403 || code === 4 || code === 7;
      if (!settling && (reply.status < 500 || attempt >= 6)) break;
    }
    await sleep(5_000);
  }
  throw new Failed(`HEC did not accept the data. ${last}`);
}

async function loadData(id: string, manifest: WorkshopManifest, s: Splunk) {
  let state = loadState(id);
  if (!state.data) state = updateState(id, (st) => void (st.data = { end: anchorDay(manifest.data!), sent: 0, loaded: false }));
  if (!state.data!.loaded) {
    const token = await secrets.get(hecSecret(hecName(id, state)));
    if (!token) throw new Failed("The HEC token is not in the keychain. Check again to create it.");
    const events = await storyEvents(manifest, state, state.data!.end);
    const batches = Math.ceil(events.length / BATCH);
    // `sent` is saved after every batch, so a setup that stopped continues instead of sending events twice.
    for (let n = state.data!.sent; n < batches; n++) {
      await sendBatch(s, token, events.slice(n * BATCH, (n + 1) * BATCH).join("\n"));
      updateState(id, (st) => {
        st.data!.sent = n + 1;
        st.rows["setup:data"] = { light: "running", detail: `${Math.min(events.length, (n + 1) * BATCH).toLocaleString("en-US")} of ${events.length.toLocaleString("en-US")} events sent` };
      });
    }
  }
  setRow(id, "setup:data", { light: "running", detail: "Waiting for Splunk to index the events" });
  for (let i = 0; ; i++) {
    const { wrong, tooMany, total } = await compareCounts(s, manifest, state);
    if (!wrong.length) {
      updateState(id, (st) => void (st.data!.loaded = true));
      return { detail: `${total.toLocaleString("en-US")} events` };
    }
    if (tooMany || i >= 48) {
      const [f] = wrong;
      throw new Failed(`${f.sourcetype} has ${f.got} events; the workshop expects ${f.expect}.`, "fresh-names");
    }
    await sleep(5_000);
  }
}

const copyOf = (suffix: string) => Number(suffix.slice(2) || 1);

/** Before the first write: moves to names of its own when these are in use, or were cleaned up before. */
async function chooseNames(id: string, manifest: WorkshopManifest, s: Splunk) {
  const state = loadState(id);
  const { created } = state;
  if (state.data || created.indexes.length || created.hecTokens.length || created.objects.length) return;
  const names = indexNames(manifest, state);
  const used =
    copyOf(state.suffix) <= (state.retired ?? 0) ||
    (names.length > 0 && (await counts(s, names)).size > 0) ||
    (await Promise.all(manifest.writes.map((w) => OBJECTS[w.kind].get(s, actual(state, w.name), w.app)))).some((found) => found !== null);
  if (used) await useFreshNames(id, manifest);
}

/** Refuses to go on when an object the workshop will build is already there. */
async function namesAreFree(id: string, manifest: WorkshopManifest, s: Splunk): Promise<boolean> {
  for (const [i, check] of manifest.checks.entries()) {
    if (check.type === "object-absent" && !(await runRow(id, `check:${i}`, () => workshopCheck(s, check, loadState(id))))) return false;
    if (check.type === "object-absent") setRow(id, `check:${i}`, { light: "pending" });
  }
  return true;
}

/** Setup writes to Splunk, so everything it uses has to pass first. A warning isn't enough to load data. */
export function assertCanSetUp(id: string, manifest: WorkshopManifest, loading: boolean) {
  const [endpoints, prerequisites] = buildChecklist(manifest, splunk(id).deployment);
  const { rows } = loadState(id);
  const open = [...endpoints.rows, ...prerequisites.rows].filter((r) => {
    if (r.optional) return false;
    const light = rows[r.id]?.light;
    return light !== "passed" && (loading || light !== "warning");
  });
  if (open.length) throw new Error(`These have to pass before setup: ${open.map((r) => r.title).join(", ")}. Run the checks first.`);
}

/** Runs the Workshop setup group. Writes only what the manifest declares, and can be run again after a failure. */
export async function prepareWorkshop(id: string, manifest: WorkshopManifest): Promise<boolean> {
  const s = splunk(id);
  const [, , setup] = buildChecklist(manifest, s.deployment);
  assertCanSetUp(id, manifest, Boolean(manifest.data) && !loadState(id).data?.loaded);
  updateState(id, (state) => {
    for (const row of setup.rows) state.rows[row.id] = { light: "pending" };
  });
  await chooseNames(id, manifest, s);
  if (!(await namesAreFree(id, manifest, s))) return false;

  if (manifest.data) {
    const { retentionDays } = manifest.data;
    const state = loadState(id);
    const names = indexNames(manifest, state);
    if (!(await runRow(id, "setup:indexes", () => makeIndexes(id, s, names, retentionDays)))) return false;
    if (!(await runRow(id, "setup:hec", () => hecToken(id, s, hecName(id, state), names)))) return false;
    if (!(await runRow(id, "setup:data", () => loadData(id, manifest, s)))) return false;
  }
  if (manifest.guidance && !(await runRow(id, "setup:guidance", () => loadGuidance(manifest)))) return false;
  let good = true;
  for (const [i, check] of manifest.checks.entries()) {
    if (!(await runRow(id, `check:${i}`, () => workshopCheck(s, check, loadState(id))))) good = false;
  }
  return good;
}

/** Picks the first suffix no index or object uses, so the next setup makes its own copy next to what is there. */
export async function useFreshNames(id: string, manifest: WorkshopManifest) {
  // Checked before anything changes, so a refusal leaves the loaded copy in use.
  assertCanSetUp(id, manifest, Boolean(manifest.data));
  const s = splunk(id);
  const { suffix: current, retired = 0 } = loadState(id);
  const first = Math.max(copyOf(current), retired) + 1;
  for (let n = first; n < first + 100; n++) {
    const suffix = `_w${n}`;
    const taken = await Promise.all([
      ...(manifest.data?.indexes ?? []).map((i) => indexExists(s, i + suffix)),
      ...manifest.writes.map(async (w) => (await OBJECTS[w.kind].get(s, w.name + suffix, w.app)) !== null),
    ]);
    if (taken.includes(true)) continue;
    updateState(id, (state) => {
      state.suffix = suffix;
      state.unlocked = false;
      // They name the indexes of the copy that is left behind.
      state.searches = [];
      state.actions = [];
      delete state.data;
    });
    return suffix;
  }
  throw new Error("No free name was found.");
}

/** Deletes what the runner created in this workshop, and nothing else. */
export async function cleanUp(id: string) {
  const s = splunk(id);
  const { created, suffix, retired = 0 } = loadState(id);
  const last = created.indexes.length ? Math.max(copyOf(suffix), retired) : retired;
  const gone = (reply: Reply, what: string) => {
    if (!ok(reply) && reply.status !== 404) throw new Error(`${what} can't be deleted. ${splunkMessage(reply)}`);
  };
  for (const o of created.objects) {
    await OBJECTS[o.kind].remove(s, o.name, o.app);
    updateState(id, (st) => void (st.created.objects = st.created.objects.filter((x) => x.name !== o.name || x.app !== o.app || x.kind !== o.kind)));
  }
  for (const name of created.hecTokens) {
    gone(await deleteHecToken(s, name), `HEC token ${name}`);
    secrets.remove(hecSecret(name));
    updateState(id, (st) => void (st.created.hecTokens = st.created.hecTokens.filter((x) => x !== name)));
  }
  for (const name of created.indexes) {
    gone(s.deployment === "cloud" ? await s.acs(`/indexes/${name}`, undefined, "DELETE") : await s.rest(`/services/data/indexes/${name}`, undefined, "DELETE"), `Index ${name}`);
    updateState(id, (st) => void (st.created.indexes = st.created.indexes.filter((x) => x !== name)));
  }
  await deleteIssued(id);
  rmSync(objectsFolder(id), { recursive: true, force: true });
  resetState(id, last || undefined);
}
