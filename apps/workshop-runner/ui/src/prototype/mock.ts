import type {
  Connection,
  Progress,
  RowState,
  ViewData,
  WorkshopManifest,
} from "../../../shared/types";
import { buildChecklist } from "../../../shared/kinds";
import type { HostState, Runner } from "../runner";

// Prototype only: stands in for the runner server, Splunk, and the chat, so the wizard can be clicked through alone.

export const SAMPLE_VALUES: Record<string, string> = {
  webUrl: "https://example.splunkcloud.com",
  stack: "example",
  mcpUrl: "https://example.splunkcloud.com:8089/services/mcp",
  mcpToken: "demo-mcp",
  restUrl: "https://example.splunkcloud.com:8089",
  restToken: "demo-token",
  hecUrl: "https://http-inputs-example.splunkcloud.com",
};

export function sampleValues(deployment: Connection["deployment"]): Record<string, string> {
  if (deployment === "cloud") return { ...SAMPLE_VALUES };
  return Object.fromEntries(
    Object.entries(SAMPLE_VALUES).map(([k, v]) => [
      k,
      v.replace("example.splunkcloud.com", "splunk.local"),
    ]),
  );
}

const FAILURES: Record<string, string> = {
  "requirement:ai-toolkit": "AI Toolkit is missing on the search head.",
  "endpoint:splunk.rest": "REST API did not answer on port 8089.",
};
const PROBLEMS: Record<string, string> = {
  trustTls:
    "This server's certificate isn't one your computer trusts. That is normal for a self-signed certificate. Select this if the server is yours.",
  mcpToken:
    "Splunk didn't create an MCP token for you (HTTP 403). Create one in the Splunk MCP Server app and enter it here.",
};
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** `?screen=ready-new|ready-progress|ready-green|run|step-card|update`, `&theme=`, `&width=`, `&deployment=`. */
export function mockRunner(manifest: WorkshopManifest): Runner {
  const params = new URLSearchParams(location.search);
  const screen = params.get("screen") || "ready-new";
  const started = !screen.startsWith("ready") || screen.includes("green");
  const isNew = screen === "ready-new" || screen === "ready";
  const connection: Connection = {
    deployment: params.get("deployment") === "enterprise" ? "enterprise" : "cloud",
    values: isNew ? {} : { ...SAMPLE_VALUES },
    saved: [],
  };
  const groups = () => buildChecklist(manifest, connection.deployment);
  const progress: Progress = {
    rows: {},
    searches: started
      ? [
          {
            step: 1,
            title: "Hosts with the most events",
            spl: 'index=main sourcetype="demo" | stats count by host | sort - count | head 10',
            earliest: "-90d",
            latest: "now",
            app: "search",
          },
        ]
      : [],
    skills: started
      ? [
          {
            step: 1,
            name: "splunk-search",
            summary: "Run bounded, read-only Splunk SPL searches.",
            url: "https://github.com/splunk/splunk-agent-skills/tree/main/skills/splunk-search",
          },
        ]
      : [],
    actions: started
      ? [
          {
            step: 1,
            title: "Created dashboard example",
            via: "splunkctl",
            command: "splunkctl dashboard add example --file example.xml --app search",
          },
        ]
      : [],
    steps: manifest.steps.map((_, i) => (started && !i ? "Done" : "")),
    current: started ? 1 : 0,
    begun: !isNew,
    unlocked: started,
    revision: "1",
  };
  const set = (index: number, state: RowState, only?: string) =>
    groups()[index].rows.forEach((r) => (!only || r.id === only) && (progress.rows[r.id] = state));
  if (started) [0, 1, 2].forEach((i) => set(i, { light: "passed" }));
  if (screen.includes("progress")) {
    [0, 1].forEach((i) => set(i, { light: "passed" }));
    set(
      1,
      { light: "failed", detail: FAILURES["requirement:ai-toolkit"] },
      "requirement:ai-toolkit",
    );
  }
  const copy = () => structuredClone(progress);
  const host: HostState = {
    dark:
      params.get("theme") === "dark" ||
      (!params.has("theme") && matchMedia("(prefers-color-scheme: dark)").matches),
    fullscreen: !(screen.includes("card") || ["560", "320"].includes(params.get("width") ?? "")),
  };
  const listeners: ((h: HostState) => void)[] = [];

  async function run(index: number) {
    set(index, { light: "running" });
    await sleep(850);
    set(index, { light: "passed" });
    if (index === 0 && connection.values.restUrl?.includes("unreachable")) {
      set(0, { light: "failed", detail: FAILURES["endpoint:splunk.rest"] }, "endpoint:splunk.rest");
      return false;
    }
    return true;
  }

  return {
    live: false,
    view: screen.includes("card")
      ? "card"
      : screen === "update"
        ? "update"
        : screen.startsWith("ready")
          ? "wizard"
          : "guide",
    host,
    onHost: (listener) => void listeners.push(listener),
    load: async (): Promise<ViewData> => ({
      manifest,
      progress: copy(),
      connection: structuredClone(connection),
      runner: {
        version: "0.1.0",
        required: "0.2.0",
        download: "/downloads/splunk-workshop-runner.mcpb",
        outdated: screen === "update",
      },
    }),
    progress: async () => copy(),
    // `?ask=trustTls,mcpToken` shows the form when the runner couldn't find something.
    async saveConnection(next) {
      await sleep(600);
      const found = sampleValues(next.deployment);
      const missing = (params.get("ask") ?? "")
        .split(",")
        .filter((key) => key && !next.values[key]);
      const ask = Object.fromEntries(
        missing.map((key) => [key, PROBLEMS[key] ?? "The connection timed out."]),
      );
      return structuredClone(
        Object.assign(connection, { ...next, values: { ...found, ...next.values }, ask }),
      );
    },
    async job(kind) {
      const setUp = groups()[2].rows.every((r) => progress.rows[r.id]?.light === "passed");
      progress.job = kind === "fresh-names" ? "setup" : kind;
      void (async () => {
        if (kind === "cleanup")
          Object.assign(progress, {
            searches: [],
            skills: [],
            actions: [],
            rows: {},
            steps: manifest.steps.map(() => ""),
            current: 0,
            begun: false,
            unlocked: false,
          });
        else if (kind === "check") {
          [0, 1].forEach((i) => set(i, { light: "pending" }));
          if ((await run(0)) && (await run(1)) && setUp) await run(2);
        } else await run(2);
        if (groups().every((g) => g.rows.every((r) => progress.rows[r.id]?.light === "passed"))) {
          progress.unlocked = true;
        }
        delete progress.job;
      })();
      return copy();
    },
    async forgetTokens() {
      connection.saved = [];
      return copy();
    },
    async saveSteps(change) {
      Object.assign(progress, change);
      return copy();
    },
    send: async () => {},
    open: async () => {},
    async fullscreen(on) {
      host.fullscreen = on;
      listeners.forEach((l) => l({ ...host }));
    },
    tell: () => {},
  };
}
