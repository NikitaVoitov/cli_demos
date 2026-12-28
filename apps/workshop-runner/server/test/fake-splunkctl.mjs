// Stands in for splunkctl: notes each call, and keeps the last dashboard file it was given.
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

export function fakeSplunkctl({ version = "0.1.2", fails = "" } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), "splunkctl-"));
  const program = path.join(dir, "splunkctl");
  const log = path.join(dir, "log.jsonl");
  writeFileSync(
    program,
    `#!${process.execPath}
const fs = require("node:fs"), args = process.argv.slice(2), text = args.join(" ");
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ args, host: process.env.SPLUNKCTL_HOST, token: process.env.SPLUNKCTL_TOKEN, extra: Object.keys(process.env).filter((k) => k.startsWith("WORKSHOP")) }) + "\\n");
const kept = ${JSON.stringify(path.join(dir, "kept.xml"))};
if (args[0] === "version") console.log("splunkctl ${version} (commit: x)");
else if (${JSON.stringify(fails)} && text.includes(${JSON.stringify(fails)})) { console.error('warning: no config\\n{"error":"connection error: Get \\\\"https://stack.example:8089/x\\\\": refused","code":"CONNECTION_ERROR"}'); process.exit(5); }
else if (args.includes("--file")) { fs.copyFileSync(args[args.indexOf("--file") + 1], kept); console.log("[]"); }
else if (text.includes("dashboard show")) console.log(JSON.stringify([{ "eai:data": fs.readFileSync(kept, "utf8") }]));
else console.log('[{"name":"main"}]');
`,
  );
  chmodSync(program, 0o755);
  return { program, calls: () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []) };
}
