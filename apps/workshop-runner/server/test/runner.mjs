// Starts the packed runner the way Claude Desktop does, and talks to it over stdio.
import { spawn } from "node:child_process";
import { createReadStream, existsSync } from "node:fs";
import http from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { mockSkills } from "./mock-skills.mjs";

const root = path.resolve(import.meta.dirname, "../..");
export const WORKSHOP = "so-12-fraud-ato-investigation";
export const ENTRY = process.env.WORKSHOP_ENTRY || path.join(root, "dist/mcpb/server/index.js");

/** The hub's published files, without starting the hub. */
export async function mockHub(change = (files) => files) {
  const { buildWorkshops } = await import(path.join(root, "../hub/plugins/workshops.ts"));
  return serve(change(buildWorkshops(path.join(root, "../../scenarios"), root).files));
}

/** A hub that answers with these files. */
export async function serve(files) {
  const server = http.createServer((req, res) => {
    const body = files.get(req.url);
    // Like the real hub, unknown paths get the page with status 200.
    res.writeHead(200, { "Content-Type": body ? (req.url.endsWith(".json") ? "application/json" : "application/octet-stream") : "text/html" });
    res.end(body ?? "<!doctype html>");
  });
  await new Promise((done) => server.listen(0, "localhost", done));
  return { url: `http://localhost:${server.address().port}`, close: () => (server.closeAllConnections(), server.close()) };
}

/** One stand-in for the skills repository, shared by the tests that don't change it. */
let shared;
export const sharedSkills = () => (shared ??= mockSkills());

export async function startRunner({ hub, splunk, home = mkdtempSync(path.join(tmpdir(), "workshops-")), env = {}, routes }) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    // `routes` sends real host names and ports to the stand-ins; every other one of theirs refuses.
    args: [...(routes ? ["--import", path.join(import.meta.dirname, "routes.mjs")] : []), ENTRY],
    stderr: "pipe",
    env: {
      ...process.env,
      WORKSHOP_HOME: home,
      WORKSHOP_HUB_URL: hub,
      WORKSHOP_SECRETS: "memory",
      WORKSHOP_BROWSER: "none",
      WORKSHOP_SPLUNKCTL: "none",
      WORKSHOP_SKILLS_URL: env.WORKSHOP_SKILLS_URL ?? (await sharedSkills()).url,
      WORKSHOP_WAIT_SCALE: "0.002",
      ...(splunk && { WORKSHOP_ACS_URL: splunk.base, NODE_EXTRA_CA_CERTS: splunk.certPath }),
      ...(routes && { TEST_ROUTES: JSON.stringify(routes) }),
      ...env,
    },
  });
  const client = new Client({ name: "test", version: "0" }, { versionNegotiation: { mode: "legacy" } });
  await client.connect(transport);
  // Every tool but these two takes the workshop; tests that need another one pass it.
  const call = async (name, args = {}) => {
    const bare = name === "workshop_start" || name === "workshop_probe_endpoint";
    const reply = await client.callTool({ name, arguments: bare ? args : { workshop: WORKSHOP, ...args } });
    return { ...reply, text: reply.content.map((c) => c.text).join("\n") };
  };
  const progress = async (args) => (await call("wizard_get_progress", args)).structuredContent;
  const JOBS = { check: ["wizard_run_checks", {}], setup: ["wizard_run_setup", { separate_copy: false }], "fresh-names": ["wizard_run_setup", { separate_copy: true }], cleanup: ["wizard_clean_up", { forget_tokens: false }] };
  const job = async (kind, args = {}) => {
    const [name, defaults] = JOBS[kind];
    const started = await call(name, { ...defaults, ...args });
    if (started.isError) return started;
    for (;;) {
      const p = await progress(args.workshop && { workshop: args.workshop });
      if (!p.job) return p;
      await new Promise((done) => setTimeout(done, 20));
    }
  };
  return { client, call, progress, job, home, close: () => client.close() };
}
