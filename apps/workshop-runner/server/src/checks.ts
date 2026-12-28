import { buildChecklist, CONNECTIONS, SPLUNKCTL } from "../../shared/kinds.ts";
import { atLeast } from "../../shared/version.ts";
import type { Check, ConnectionKind, Requirement, RowState, WorkshopManifest } from "../../shared/types.ts";
import { BRIEF, patiently, request, splunkMessage } from "./http.ts";
import { hubFile } from "./hub.ts";
import { hecName, readHecToken } from "./hec.ts";
import { OBJECTS } from "./objects.ts";
import { splunk, type Splunk } from "./splunk.ts";
import { checkSplunkctl } from "./splunkctl.ts";
import { loadState, updateState, type WorkshopState } from "./store.ts";
import { storyAge } from "./story.ts";

type Result = Omit<RowState, "light"> | void;
/** A check that failed for a known reason: the message is the row's one-line detail. */
export class Failed extends Error {
  constructor(
    message: string,
    readonly action?: RowState["action"],
  ) {
    super(message);
  }
}

export const setRow = (id: string, row: string, state: RowState) =>
  updateState(id, (s) => void (s.rows[row] = { ...state, checkedAt: new Date().toISOString() }));

const GATEWAY = (status: number) => `Splunk's gateway answered HTTP ${status}, so the service may be busy. Try again in a minute.`;

/** Runs one check and records its light. Returns whether the workshop can go on. */
export async function runRow(id: string, row: string, check: () => Promise<Result>, needed = true): Promise<boolean> {
  setRow(id, row, { light: "running" });
  try {
    setRow(id, row, { light: "passed", ...((await check()) ?? {}) });
    return true;
  } catch (error: any) {
    if (!needed) {
      setRow(id, row, { light: "warning", detail: `${error.message.replace(/[^.]$/, "$&.")} The workshop's data is already loaded, so you can go on without it.` });
      return true;
    }
    setRow(id, row, { light: "failed", detail: error.message, ...(error instanceof Failed && error.action && { action: error.action }) });
    return false;
  }
}

const ok = (reply: { status: number }) => reply.status >= 200 && reply.status < 300;

const endpointChecks: Record<string, (s: Splunk) => Promise<Result>> = {
  async splunk(s) {
    const reply = await patiently(() => request(`${s.url("webUrl")}/en-US/account/login`, { trust: s.trust }));
    if (reply.status >= 400) throw new Failed(`Splunk Web answered HTTP ${reply.status}. Check the URL.`);
  },
  async "splunk.mcp"(s) {
    if (!s.connected) throw new Failed(s.ask.mcpToken ?? "There is no MCP token yet. It is created when you check the connections in the wizard and the REST API accepts your Splunk token.");
    const tools = await s.listTools();
    if (!tools.some((t) => t.name === "splunk_run_query")) throw new Failed("The MCP server answers, but it has no splunk_run_query tool.");
    return { detail: `${tools.length} tools` };
  },
  async "splunk.rest"(s) {
    const reply = await s.rest("/services/server/info");
    if (reply.status === 401) throw new Failed("The Splunk token was refused. It has to be a token from Settings > Tokens, and not expired.");
    if (BRIEF.includes(reply.status)) throw new Failed(GATEWAY(reply.status));
    if (!ok(reply) || !reply.json?.entry) throw new Failed(`This doesn't look like the Splunk REST API. ${splunkMessage(reply)}`);
  },
  async "splunk.hec"(s) {
    const reply = await s.hecHealth();
    if (BRIEF.includes(reply.status)) throw new Failed(GATEWAY(reply.status));
    if (!ok(reply)) throw new Failed(`HEC is not healthy. ${splunkMessage(reply)}`);
  },
  async "splunk.acs"(s) {
    // Setup needs this list too, and ACS answers it in about a second. Its list of indexes takes ten.
    const reply = await s.acs("/inputs/http-event-collectors?count=1");
    if (reply.status === 401 || reply.status === 403) throw new Failed("ACS refused the Splunk token. Its user needs the sc_admin role.");
    if (BRIEF.includes(reply.status)) throw new Failed(GATEWAY(reply.status));
    if (reply.status === 404) throw new Failed("ACS doesn't know this stack name.");
    if (!ok(reply)) throw new Failed(`ACS did not accept the request. ${splunkMessage(reply)}`);
  },
};

async function content(s: Splunk, path: string) {
  const reply = await s.rest(path);
  if (!ok(reply)) throw new Failed(`Splunk did not answer this check. ${splunkMessage(reply)}`);
  return reply.json.entry as { name: string; content: any }[];
}

function prerequisite(s: Splunk, r: Requirement, manifest: WorkshopManifest, facts: ReturnType<typeof factsOf>): Promise<Result> {
  const failure = manifest.guides[r.guide].failure ?? "This requirement is not met.";
  const checks: { [T in Requirement["type"]]?: () => Promise<Result> } = {
    "splunk-version": async () => {
      const { version, instance_type } = await facts.info();
      const cloud = instance_type === "cloud";
      if (cloud !== (s.deployment === "cloud")) {
        throw new Failed(`This is Splunk ${cloud ? "Cloud" : "Enterprise"} ${version}. Choose Splunk ${cloud ? "Cloud" : "Enterprise"} under Connection details.`);
      }
      const minimum = (r as any)[s.deployment];
      if (minimum && !atLeast(version, minimum)) throw new Failed(`${failure} It is ${version}; the workshop needs ${minimum}.`);
      return { detail: version };
    },
    "license-authenticated": async () => {
      const info = await facts.info();
      if (info.isFree === true || info.isFree === "1") throw new Failed(failure);
    },
    "token-auth": async () => {
      const [entry] = await content(s, "/services/admin/token-auth/tokens_auth");
      if (entry?.content.disabled === true || entry?.content.disabled === "1") throw new Failed(failure);
    },
    app: async () => {
      const rule = r as Extract<Requirement, { type: "app" }>;
      const app = (await facts.apps()).find((a) => (rule.id ? a.name === rule.id : a.name.startsWith(rule.idPrefix!)));
      if (!app || app.content.disabled === true) throw new Failed(failure);
      const version = String(app.content.version ?? "");
      if (rule.min && !atLeast(version, rule.min)) throw new Failed(`${failure} It is ${version}; the workshop needs ${rule.min}.`);
      return { detail: version };
    },
    capability: async () => {
      const { capabilities } = await facts.context();
      const missing = (r as Extract<Requirement, { type: "capability" }>).all.filter((c) => !capabilities.includes(c));
      if (missing.length) throw new Failed(`${failure} Missing: ${missing.join(", ")}.`);
    },
  };
  return checks[r.type]!();
}

/** Answers several requirements share, read once per run. */
function factsOf(s: Splunk) {
  const once = <T>(load: () => Promise<T>) => {
    let value: Promise<T> | undefined;
    return () => (value ??= load());
  };
  return {
    info: once(async () => (await content(s, "/services/server/info"))[0].content),
    apps: once(() => content(s, "/services/apps/local?count=0")),
    context: once(async () => (await content(s, "/services/authentication/current-context"))[0].content),
  };
}

export const actual = (state: WorkshopState, name: string) => `${name}${state.suffix}`;

export const indexNames = (manifest: WorkshopManifest, state: WorkshopState) => (manifest.data?.indexes ?? []).map((i) => actual(state, i));

/** Events per index and sourcetype in the given indexes. */
export async function counts(s: Splunk, indexes: string[]): Promise<Map<string, number>> {
  const rows = await s.search(`| tstats count where ${indexes.map((i) => `index="${i}"`).join(" OR ")} by index sourcetype`);
  return new Map(rows.map((r) => [`${r.index} ${r.sourcetype}`, Number(r.count)]));
}

/** Compares the loaded events with what the manifest expects. */
export async function compareCounts(s: Splunk, manifest: WorkshopManifest, state: WorkshopState) {
  const found = await counts(s, indexNames(manifest, state));
  const files = manifest.data!.files;
  const wrong = files
    .map((f) => ({ ...f, got: found.get(`${actual(state, f.index)} ${f.sourcetype}`) ?? 0 }))
    .filter((f) => f.got !== f.expect);
  return { wrong, tooMany: wrong.some((f) => f.got > f.expect), total: files.reduce((n, f) => n + f.expect, 0) };
}

export async function workshopCheck(s: Splunk, check: Check, state: WorkshopState): Promise<Result> {
  if (check.type === "spl") {
    const [row] = await s.search(check.search);
    const value = Number(row?.[check.expect.field]);
    const { op, value: want } = check.expect;
    if (!(op === ">" ? value > want : op === ">=" ? value >= want : value === want)) throw new Failed("The search ran, but its result is not what the workshop expects.");
    return;
  }
  const name = actual(state, check.name);
  // The dashboard Claude built in this workshop is meant to be there.
  if (state.created.objects.some((o) => o.kind === check.kind && o.name === name && o.app === check.app)) return { detail: `${name} was created in this workshop` };
  if ((await OBJECTS[check.kind].get(s, name, check.app)) !== null) {
    throw new Failed(`A ${check.kind} named ${name} already exists. The workshop won't overwrite it.`, "fresh-names");
  }
}

async function verifySetup(id: string, manifest: WorkshopManifest, s: Splunk) {
  const state = loadState(id);
  let good = true;
  if (manifest.data) {
    good = (await runRow(id, "setup:indexes", async () => {
      const names = indexNames(manifest, state);
      const present = new Set([...(await counts(s, names)).keys()].map((k) => k.split(" ")[0]));
      const missing = names.filter((n) => !present.has(n));
      if (missing.length) throw new Failed(`No events in ${missing.join(", ")}.`, "fresh-names");
    })) && good;
    good = (await runRow(id, "setup:hec", async () => void (await readHecToken(s, hecName(id, state))), !state.data?.loaded)) && good;
    good = (await runRow(id, "setup:data", async () => {
      const { wrong, total } = await compareCounts(s, manifest, state);
      if (wrong.length) throw new Failed(`${wrong[0].sourcetype}: ${wrong[0].got} of ${wrong[0].expect} events.`, "fresh-names");
      const age = storyAge(manifest.data!, state.data!.end);
      if (age > manifest.data!.freshDays) throw new Failed(`The story ended ${age + 1} days ago, so the prompts no longer match it. Load a fresh copy.`, "fresh-names");
      return { detail: `${total.toLocaleString("en-US")} events` };
    })) && good;
  }
  if (manifest.guidance) good = (await runRow(id, "setup:guidance", () => loadGuidance(manifest))) && good;
  for (const [i, check] of manifest.checks.entries()) {
    const passed = await runRow(id, `check:${i}`, () => workshopCheck(s, check, state));
    good &&= passed;
  }
  return good;
}

export async function loadGuidance(manifest: WorkshopManifest): Promise<Result> {
  const files = Object.values(manifest.guidance!.files);
  await Promise.all(files.map(hubFile));
  return { detail: `${files.length} files` };
}

/** Looks for splunkctl. The workshop goes on either way. */
async function splunkctlRow(id: string, s: Splunk) {
  setRow(id, SPLUNKCTL.id, { light: "running" });
  const found = await checkSplunkctl(s);
  const instead = "The workshop uses Splunk's REST API instead.";
  setRow(
    id,
    SPLUNKCTL.id,
    "version" in found
      ? { light: "passed", detail: found.version }
      : "missing" in found
        ? { light: "skipped", detail: `Splunk's command-line tool isn't on this computer. ${instead}` }
        : { light: "warning", detail: `${found.problem} ${instead}` },
  );
  return true;
}

/** Checks endpoints, then prerequisites, then (when the workshop was set up) what setup made. Never writes to Splunk. */
export async function checkReadiness(id: string, manifest: WorkshopManifest): Promise<boolean> {
  const s = splunk(id);
  const [endpoints, prerequisites, setup] = buildChecklist(manifest, s.deployment);
  updateState(id, (state) => {
    const wasSetUp = Boolean(state.data?.loaded) || !manifest.data;
    for (const row of [...endpoints.rows, ...prerequisites.rows, ...(wasSetUp ? setup.rows : [])]) state.rows[row.id] = { light: "pending" };
  });

  const loaded = Boolean(loadState(id).data?.loaded);
  for (const row of endpoints.rows) setRow(id, row.id, { light: "running", detail: "Reading your saved tokens" });
  await s.unlock();

  const reached = new Map(
    endpoints.rows.map((row) => {
      const kind = row.id.slice("endpoint:".length) as ConnectionKind;
      return [kind, runRow(id, row.id, () => endpointChecks[kind](s), !(loaded && CONNECTIONS[kind].forLoading))];
    }),
  );
  // The prerequisites only need the REST API, so they don't wait for a slower endpoint.
  const facts = factsOf(s);
  const met = Promise.resolve(reached.get("splunk.rest")).then(
    (rest) =>
      rest !== false &&
      Promise.all(
        prerequisites.rows.map((row) => {
          if (row.id === SPLUNKCTL.id) return splunkctlRow(id, s);
          const r = manifest.requirements.find((x) => `requirement:${x.guide}` === row.id)!;
          return runRow(id, row.id, () => prerequisite(s, r, manifest, facts));
        }),
      ).then((all) => !all.includes(false)),
  );
  const everything = await Promise.all([...reached.values(), met]);
  if (everything.includes(false)) return false;
  return loaded ? verifySetup(id, manifest, s) : true;
}
