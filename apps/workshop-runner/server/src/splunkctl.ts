import { execFile } from "node:child_process";
import { accessSync, constants, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { atLeast } from "../../shared/version.ts";
import { HOME } from "./config.ts";
import type { Splunk } from "./splunk.ts";

/** splunkctl, Splunk's command line, if the visitor has installed it. The workshop also runs without it. */
const MINIMUM = "0.1.2";
const WINDOWS = process.platform === "win32";
const FILE = WINDOWS ? "splunkctl.exe" : "splunkctl";

// Claude Desktop starts extensions with a short PATH, so the usual places are looked at too.
const PLACES = [
  ...(process.env.PATH ?? "").split(path.delimiter),
  ...(WINDOWS ? [path.join(process.env.LOCALAPPDATA ?? homedir(), "Programs", "splunkctl")] : ["/usr/local/bin", "/opt/homebrew/bin"]),
  ...["bin", ".local/bin", "go/bin", "splunkctl"].map((dir) => path.join(homedir(), dir)),
];

/** WORKSHOP_SPLUNKCTL names the program, or turns it off with "none". */
function find(): string | undefined {
  const chosen = process.env.WORKSHOP_SPLUNKCTL;
  if (chosen === "none") return undefined;
  return (chosen ? [chosen] : PLACES.filter(path.isAbsolute).map((dir) => path.join(dir, FILE))).find((file) => {
    try {
      accessSync(file, constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
}

const PASSED_ON = ["PATH", "HOME", "USERPROFILE", "SystemRoot", "TEMP", "TMP", "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "https_proxy", "http_proxy", "no_proxy", "SSL_CERT_FILE", "SSL_CERT_DIR"];

/** Runs one command. The token goes in through the environment, never on the command line. */
async function run(args: string[], connection: Record<string, string> = {}): Promise<string> {
  const program = find();
  if (!program) throw new Error("splunkctl isn't installed on this computer.");
  const env = { ...Object.fromEntries(PASSED_ON.flatMap((k) => (process.env[k] ? [[k, process.env[k]!]] : []))), ...connection };
  return new Promise((done, fail) => {
    execFile(program, args, { env, timeout: 130_000, maxBuffer: 20_000_000, windowsHide: true }, (error, stdout, stderr) => {
      if (!error) return done(stdout.trim());
      let said = "";
      for (const line of stderr.split("\n")) {
        try {
          said = String(JSON.parse(line).error ?? said);
        } catch {
          // Warnings aren't JSON.
        }
      }
      fail(new Error(`splunkctl: ${(said || (error.killed ? "no answer in time" : "it could not run")).replace(/https?:\/\/[^\s"]+/g, "Splunk").slice(0, 300)}`));
    });
  });
}

async function connected(s: Splunk, args: string[], write = false) {
  return run([write ? "--yes" : "--read-only", ...(s.trust ? ["--insecure"] : []), "--timeout", "120", "--output", "json", ...args], {
    SPLUNKCTL_HOST: s.url("restUrl"),
    SPLUNKCTL_TOKEN: await s.restToken(),
  });
}

/** The version when it can be used with this Splunk, or why it can't. */
export async function checkSplunkctl(s: Splunk): Promise<{ version: string } | { missing: true } | { problem: string }> {
  if (!find()) return { missing: true };
  try {
    const version = /\d+(?:\.\d+)+/.exec(await run(["version"]))?.[0] ?? "";
    if (!atLeast(version, MINIMUM)) return { problem: `splunkctl ${version} is installed; the workshop uses ${MINIMUM} or later.` };
    await connected(s, ["server", "info"]);
    return { version };
  } catch (error: any) {
    return { problem: `${error.message.replace(/[^.]$/, "$&.")}` };
  }
}

export const showDashboard = async (s: Splunk, name: string, app: string) => {
  const value = JSON.parse(await connected(s, ["dashboard", "show", name, "--app", app]));
  return String((Array.isArray(value) ? value[0] : value)?.["eai:data"] ?? "");
};

const quoted = (text: string) => (/^[\w./:~-]+$/.test(text) ? text : `"${text}"`);

/** Creates or replaces a dashboard from a file that stays in the workshop's folder. Returns the command, as a person would type it. */
export async function saveDashboard(s: Splunk, folder: string, name: string, app: string, xml: string, exists: boolean): Promise<string> {
  mkdirSync(folder, { recursive: true });
  const file = path.join(folder, `${name}.xml`);
  writeFileSync(file, xml, { mode: 0o600 });
  const args = ["dashboard", exists ? "edit" : "add", name, "--file", file, "--app", app];
  await connected(s, args, true);
  const shown = file.startsWith(homedir() + path.sep) && !WINDOWS && !/\s/.test(file) ? file.replace(homedir(), "~") : file;
  return ["splunkctl", ...args.map((a) => (a === file ? quoted(shown) : quoted(a)))].join(" ");
}

export const objectsFolder = (id: string) => path.join(HOME, id, "objects");

// What Claude may run by itself: commands that only read. Left out are the ones that can print secrets (credential,
// config, conf, hec, kv, raw) and the ones that search, because searches go through the Splunk MCP Server.
const READS = `
acl show
app display
cluster-buckets list
cluster-config list
cluster-generation list
cluster-peers list
dashboard list
dashboard show
data-model acceleration show
data-model list
dist-search peer list
eventtype list
field-extraction list
fired-alert list
forwarder list
index list
introspection indexer
introspection processors
introspection queues
jobs list
jobs status
kv collection list
license messages
license pools
license stacks
license usage
lookup list
lookup-file list
macro list
maintenance-mode show
role list
saved-search list
schema
server health
server info
server messages
serverclass list
shcluster-captain-info list
shcluster-members list
shcluster-status show
version
whoami
workload-pool list
workload-rule list`
  .trim()
  .split("\n");
const FLAGS = ["--app", "--name", "--owner", "--type", "--group", "--param", "--compact", "--groups"];

/** Checks a command Claude asked for. Only listed commands, a few flags, and plain values get through. */
export function readOnly(args: string[]): string[] {
  const words = args[0] === "splunkctl" ? args.slice(1) : args;
  const command = READS.find((c) => c.split(" ").every((word, i) => words[i] === word));
  if (!command) throw new Error(`Only these splunkctl commands can run here: ${READS.join(", ")}. Searches go through splunk_mcp_run_query.`);
  for (const word of words.slice(command.split(" ").length)) {
    const [flag, ...value] = word.split("=");
    const isFlag = word.startsWith("-");
    if (isFlag && !FLAGS.includes(flag)) throw new Error(`The flag ${flag} can't be used here. These can: ${FLAGS.join(", ")}.`);
    const plain = isFlag ? value.join("=") : word;
    if (!/^[\w .:@*=-]{0,200}$/.test(plain) || plain.includes("..")) throw new Error(`"${plain.slice(0, 60)}" isn't a plain name or value.`);
  }
  return words;
}

/** Runs a checked read-only command. Returns its output and the command as a person would type it. */
export async function runReadOnly(s: Splunk, args: string[]) {
  const words = readOnly(args);
  return { output: await connected(s, words), command: ["splunkctl", ...words.map(quoted)].join(" ") };
}
