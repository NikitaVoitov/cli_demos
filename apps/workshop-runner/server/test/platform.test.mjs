// What depends on the computer: the system keychain and files that several processes write. CI runs these on every platform
// the extension ships for, against the packed extension (WORKSHOP_ENTRY).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, utimesSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { mockSplunk, TOKENS } from "./mock-splunk.mjs";
import { ENTRY, serve, sharedSkills, startRunner } from "./runner.mjs";

// Never a real workshop's ID: the keychain is this computer's own, and may hold the tokens of someone who uses the extension.
const ID = `test-${randomUUID()}`;
const SERVICE = "Splunk Workshop Runner";
after(async () => (await sharedSkills()).close());

/** A hub with one workshop that only connects to Splunk. */
function smallHub() {
  const manifest = {
    schema: 1, id: ID, title: ID, durationMinutes: 1, version: 1, minRunner: "0.1.0", environments: ["enterprise"], summary: "", overview: { scenario: "", role: "", objectives: [] },
    connections: ["splunk", "splunk.mcp", "splunk.rest"], requirements: [], guides: {}, checks: [], writes: [], steps: [],
    completion: { title: "", message: "", action: "", splunk: { label: "", path: "/" } },
  };
  const body = Buffer.from(JSON.stringify(manifest));
  const url = `/workshops/${ID}.json`;
  const workshops = [{ id: ID, title: ID, version: 1, minRunner: "0.1.0", url, sha256: createHash("sha256").update(body).digest("hex") }];
  const catalog = { runner: { latest: "0.1.0", minimum: "0.1.0", download: "/x.mcpb" }, workshops };
  return serve(new Map([[url, body], ["/workshops/index.json", Buffer.from(JSON.stringify(catalog))]]));
}

// The extension isn't offered for Linux, and CI's Linux has no keychain.
const skip = process.platform === "linux" && "the extension doesn't ship for Linux";
for (const [size, length] of [["short", 40], ["long", 5_000]]) {
  test(`the system keychain on ${process.platform}-${process.arch} keeps a ${size} token, and forgets it`, { skip }, async (t) => {
    // The packed extension's own keychain library, so a missing build fails here too.
    const { Entry } = createRequire(ENTRY)("@napi-rs/keyring");
    // By name only. Listing the service's entries reads all of them, and macOS then asks for access to the real ones.
    const entries = ["restToken", "mcpToken", ...Array.from({ length: 9 }, (_, n) => `mcpToken#${n + 2}`)].map((key) => new Entry(SERVICE, `${ID}:${key}`));
    const saved = () => entries.filter((entry) => entry.getPassword() !== null).length;
    const [hub, splunk] = [await smallHub(), await mockSplunk({ cloud: false })];
    const home = mkdtempSync(path.join(tmpdir(), "workshops-"));
    const start = () => startRunner({ hub: hub.url, splunk, home, env: { WORKSHOP_SECRETS: "keychain" } });
    let runner = await start();
    t.after(async () => {
      for (const entry of entries) entry.deletePassword();
      await runner.close();
      await splunk.close();
      hub.close();
    });
    const workshop = { workshop: ID };
    const mcpToken = "t".repeat(length - 1) + "!";
    splunk.state.mcpTokens.set("long", mcpToken);

    const started = await runner.call("workshop_start", workshop);
    assert.ok(!started.isError, started.text);
    const reply = await runner.call("wizard_save_connection", { ...workshop, deployment: "enterprise", values: splunk.values({ mcpToken }) });
    assert.ok(!reply.isError, reply.text);
    assert.equal(entries[0].getPassword(), TOKENS.rest, "it is in the system keychain");

    // A new process has nothing in memory. Splunk only accepts the tokens as they were entered.
    await runner.close();
    runner = await start();
    const { rows, error } = await runner.job("check", workshop);
    assert.equal(error, undefined);
    for (const row of ["endpoint:splunk.rest", "endpoint:splunk.mcp"]) assert.equal(rows[row].light, "passed", rows[row].detail);

    // A shorter token replaces a longer one completely.
    assert.ok(!(await runner.call("wizard_save_connection", { ...workshop, deployment: "enterprise", values: splunk.values() })).isError);
    assert.equal((await runner.job("check", workshop)).rows["endpoint:splunk.mcp"].light, "passed");

    assert.ok(!(await runner.call("wizard_forget_tokens", workshop)).isError);
    assert.equal(saved(), 0);
  });
}

/** Runs `body` in `count` processes at once, with `store` and the process's number `me`. */
async function processes(count, home, body) {
  const code = `const store = await import(${JSON.stringify(new URL("../src/store.ts", import.meta.url).href)}); const me = Number(process.env.ME); ${body}`;
  const env = { ...process.env, WORKSHOP_HOME: home, WORKSHOP_SECRETS: "memory", WORKSHOP_HUB_URL: "http://localhost" };
  const run = (me) =>
    new Promise((done) => {
      const child = spawn(process.execPath, ["--input-type=module", "-e", code], { env: { ...env, ME: String(me) }, stdio: ["ignore", "ignore", "pipe"] });
      let errors = "";
      child.stderr.on("data", (d) => (errors += d));
      child.on("close", (exit) => done({ exit, errors }));
    });
  for (const { exit, errors } of await Promise.all(Array.from({ length: count }, (_, me) => run(me)))) assert.equal(exit, 0, errors);
}

test("processes that save the same workshop at once lose nothing", async () => {
  const home = mkdtempSync(path.join(tmpdir(), "workshops-"));
  const folder = path.join(home, ID);
  const state = () => JSON.parse(readFileSync(path.join(folder, "state.json"), "utf8"));
  await processes(3, home, `for (let i = 0; i < 300; i++) store.updateState("${ID}", (s) => void s.created.indexes.push(me + "-" + i));`);
  assert.equal(new Set(state().created.indexes).size, 900);
  assert.deepEqual(readdirSync(folder), ["state.json"], "no lock or temporary file stays");

  // A process that was stopped while it saved doesn't block the others for good.
  mkdirSync(path.join(folder, "state.lock"));
  const old = new Date(Date.now() - 60_000);
  utimesSync(path.join(folder, "state.lock"), old, old);
  await processes(1, home, `store.updateState("${ID}", (s) => void (s.current = 3));`);
  assert.equal(state().current, 3);
});
