import { buildChecklist, connectionFields, DEPLOYMENTS, isOk } from "../../shared/kinds.ts";
import type { Catalog, Progress, ViewData, WorkshopManifest } from "../../shared/types.ts";
import { atLeast, RUNNER_VERSION } from "../../shared/version.ts";
import { checkReadiness } from "./checks.ts";
import { HUB } from "./config.ts";
import { loadWorkshop } from "./hub.ts";
import { cleanUp, prepareWorkshop, useFreshNames } from "./setup.ts";
import { forgetTokens, loadConnection, loadState, prefillConnection, updateState } from "./store.ts";
import { anchorDay, renderManifest } from "./story.ts";

const loaded = new Map<string, { manifest: WorkshopManifest; catalog: Catalog }>();

/** Reads a workshop from the hub. Every call names its workshop, so chats with different ones stay apart. */
export async function openWorkshop(id: string) {
  const workshop = await loadWorkshop(id);
  loaded.set(workshop.manifest.id, workshop);
  await prefillConnection(workshop.manifest.id);
  return workshop;
}

/** The workshop a call names. */
export async function workshopOf(id: string) {
  const workshop = loaded.get(id) ?? (await openWorkshop(id));
  return { id: workshop.manifest.id, ...workshop };
}

export function progressOf(id: string, manifest: WorkshopManifest): Progress {
  const state = loadState(id);
  const end = state.data?.end ?? (manifest.data ? anchorDay(manifest.data) : "");
  return {
    rows: state.rows,
    searches: state.searches ?? [],
    skills: state.skills?.used ?? [],
    actions: state.actions ?? [],
    job: state.job?.kind,
    error: state.error,
    // Runner 0.1.0 didn't save this. Steps were only open once every check had passed.
    unlocked: state.unlocked ?? Boolean(state.data?.loaded && state.steps.some(Boolean)),
    steps: manifest.steps.map((_, i) => state.steps[i] ?? ""),
    current: state.current,
    begun: state.begun,
    revision: `${manifest.version}|${state.suffix}|${end}|${loadConnection(id).saved.join()}`,
  };
}

const outdated = (manifest: WorkshopManifest, catalog: Catalog) =>
  [manifest.minRunner, catalog.runner.minimum].find((version) => !atLeast(RUNNER_VERSION, version));

export async function viewData(wanted: string): Promise<ViewData> {
  const { id, manifest, catalog } = await workshopOf(wanted);
  const required = outdated(manifest, catalog);
  return {
    manifest: renderManifest(manifest, loadState(id)),
    progress: progressOf(id, manifest),
    connection: loadConnection(id),
    runner: { version: RUNNER_VERSION, required: required ?? manifest.minRunner, download: HUB + catalog.runner.download, outdated: Boolean(required) },
  };
}

export function checklist(id: string, manifest: WorkshopManifest) {
  const { rows } = loadState(id);
  const groups = buildChecklist(manifest, loadConnection(id).deployment);
  const all = groups
    .flatMap((g) => g.rows.map((r) => ({ ...r, group: g.title, state: rows[r.id] ?? { light: "pending" as const } })))
    // Something optional that isn't there is nothing to do or to fix.
    .filter((r) => r.state.light !== "skipped");
  return { groups, all, passed: all.filter((r) => r.state.light === "passed").length, ready: all.every((r) => isOk(r.state.light)) };
}

export type JobKind = "check" | "setup" | "cleanup" | "fresh-names";
const running = new Map<string, Promise<void>>();

/** Starts a background job, unless one is running already. Its progress is in the workshop's state. */
export function startJob(id: string, manifest: WorkshopManifest, kind: JobKind, forget = false): Promise<void> {
  if (loadState(id).job) return running.get(id) ?? Promise.resolve();
  const { created } = loadState(id);
  const nothingMade = !created.indexes.length && !created.hecTokens.length && !created.objects.length;
  if (kind !== "cleanup" || !nothingMade) {
    const missing = missingFields(id, manifest);
    if (missing.length) throw new Error(`Connection details are missing: ${missing.join(", ")}. The visitor enters them in the wizard.`);
  }
  // Another process may have started one since the first look, so the job is claimed in the same step that checks for it.
  let claimed = false;
  updateState(id, (s) => {
    if (s.job) return;
    claimed = true;
    s.job = { kind: kind === "fresh-names" ? "setup" : kind, pid: process.pid };
    s.begun = true;
    delete s.error;
  });
  if (!claimed) return Promise.resolve();
  const job = (async () => {
    let error: string | undefined;
    try {
      if (kind === "check") await checkReadiness(id, manifest);
      else if (kind === "cleanup") {
        await cleanUp(id);
        // Only after everything is deleted: cleaning up needs the tokens.
        if (forget) forgetTokens(id);
      }
      else {
        if (kind === "fresh-names") await useFreshNames(id, manifest);
        await prepareWorkshop(id, manifest);
      }
    } catch (e: any) {
      error = e.message;
    }
    const allOk = kind !== "cleanup" && checklist(id, manifest).ready;
    updateState(id, (s) => {
      delete s.job;
      if (error) s.error = error;
      if (allOk) s.unlocked = true;
      for (const row of Object.values(s.rows)) if (row.light === "running") row.light = "pending";
    });
    running.delete(id);
  })();
  running.set(id, job);
  return job;
}

function missingFields(id: string, manifest: WorkshopManifest) {
  const { deployment, values, saved, ask = {} } = loadConnection(id);
  return connectionFields(manifest, deployment)
    // What the runner looks for itself is reported by the checks, except the visitor's trust in a certificate.
    .filter((f) => (f.type === "checkbox" ? ask[f.key] : !f.found && !(f.type === "secret" ? saved.includes(f.key) : values[f.key])))
    .map((f) => f.label);
}

/** Both stages as text, for Claude. */
export function statusText(id: string, manifest: WorkshopManifest): string {
  const progress = progressOf(id, manifest);
  const { all, passed } = checklist(id, manifest);
  const missing = missingFields(id, manifest);
  const lines = [
    `Workshop: ${manifest.title} (${id})`,
    `Splunk: ${DEPLOYMENTS[loadConnection(id).deployment]}`,
    `Get ready: ${passed} of ${all.length} passed${progress.job ? `; ${progress.job} is running` : ""}`,
  ];
  if (missing.length) lines.push(`Connection details still missing in the wizard: ${missing.join(", ")}`);
  if (progress.error) lines.push(`Last problem: ${progress.error}`);
  for (const r of all.filter((x) => x.state.light !== "passed")) {
    lines.push(`- ${r.group} / ${r.title}: ${r.state.light}${r.state.detail ? `. ${r.state.detail}` : ""}`);
  }
  const steps = manifest.steps.map((s, i) => `${i + 1}. ${s.label}: ${progress.steps[i] || (i === progress.current ? "current" : "not started")}`);
  lines.push(progress.unlocked ? "Run workshop: unlocked" : "Run workshop: locked until every check passes", ...steps);
  return lines.join("\n");
}
