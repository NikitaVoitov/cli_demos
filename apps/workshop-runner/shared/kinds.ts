import type { ConnectionKind, Deployment, Light, RequirementGuide, WorkshopManifest } from "./types.ts";

/** What the runner knows about each connection kind. A workshop only chooses which kinds it uses. */
export interface FieldDef {
  key: string;
  label: string;
  type: "url" | "text" | "secret" | "checkbox";
  hint?: string;
  /** Pasting an MCP client config here also fills this field with the token. */
  pasteTokenInto?: string;
}

interface ConnectionDef {
  endpoint?: string;
  /** Only loading data needs it, so a failure is a warning once the data is there. */
  forLoading?: boolean;
  when?: Deployment;
  fields: FieldDef[];
}

export const CONNECTIONS: Record<ConnectionKind, ConnectionDef> = {
  splunk: {
    endpoint: "Splunk Web",
    fields: [{ key: "webUrl", label: "Splunk Web URL", type: "url" }],
  },
  "splunk.acs": {
    endpoint: "ACS",
    when: "cloud",
    fields: [{ key: "stack", label: "Stack name", type: "text" }],
  },
  "splunk.tls": {
    when: "enterprise",
    fields: [
      { key: "trustTls", label: "Trust this host’s self-signed certificate", type: "checkbox" },
    ],
  },
  "splunk.mcp": {
    endpoint: "MCP server",
    fields: [
      {
        key: "mcpUrl",
        label: "MCP server URL",
        type: "url",
        hint: "Paste MCP config here to fill both MCP fields.",
        pasteTokenInto: "mcpToken",
      },
      { key: "mcpToken", label: "MCP token", type: "secret" },
    ],
  },
  "splunk.rest": {
    endpoint: "REST API",
    fields: [
      { key: "restUrl", label: "REST API URL", type: "url" },
      { key: "restToken", label: "REST token", type: "secret" },
    ],
  },
  "splunk.hec": {
    endpoint: "HEC",
    forLoading: true,
    fields: [{ key: "hecUrl", label: "HEC URL", type: "url" }],
  },
};

export const DEPLOYMENTS: Record<Deployment, string> = {
  cloud: "Splunk Cloud",
  enterprise: "Splunk Enterprise",
};

export interface CheckRow {
  id: string;
  title: string;
  /** What the row says while it runs. */
  doing: string;
  guide?: RequirementGuide;
  /** The workshop runs without it; the page says how to install it. */
  optional?: { install: string };
}

export interface CheckGroup {
  id: "endpoints" | "prerequisites" | "setup";
  title: string;
  rows: CheckRow[];
}

/** A check that doesn't stand in the way of the workshop. */
export const isOk = (light: Light | undefined) =>
  light === "passed" || light === "warning" || light === "skipped";

export const applies = (when: Deployment | undefined, deployment: Deployment) =>
  !when || when === deployment;

export function connectionFields(manifest: WorkshopManifest, deployment: Deployment): FieldDef[] {
  return manifest.connections
    .filter((kind) => applies(CONNECTIONS[kind].when, deployment))
    .flatMap((kind) => CONNECTIONS[kind].fields);
}

export const SPLUNKCTL: CheckRow = {
  id: "tool:splunkctl",
  title: "splunkctl (optional)",
  doing: "Checking",
  optional: { install: "https://github.com/splunk/splunkctl#installation-" },
};

/** The Get ready checklist, built from the manifest. */
export function buildChecklist(manifest: WorkshopManifest, deployment: Deployment): CheckGroup[] {
  const endpoints = manifest.connections
    .filter((kind) => CONNECTIONS[kind].endpoint && applies(CONNECTIONS[kind].when, deployment))
    // Endpoints every deployment has come first, deployment-specific ones last.
    .sort((a, b) => Number(!!CONNECTIONS[a].when) - Number(!!CONNECTIONS[b].when))
    .map((kind) => {
      const requirement = manifest.requirements.find((r) => r.type === "endpoint" && r.connection === kind);
      return {
        id: `endpoint:${kind}`,
        title: CONNECTIONS[kind].endpoint!,
        doing: "Checking",
        guide: requirement && manifest.guides[requirement.guide],
      };
    });

  const prerequisites: CheckRow[] = manifest.requirements
    .filter((r) => r.type !== "endpoint" && applies(r.when, deployment))
    .map((r) => ({
      id: `requirement:${r.guide}`,
      title: manifest.guides[r.guide].title,
      doing: "Checking",
      guide: manifest.guides[r.guide],
    }));
  // splunkctl talks to the REST API, so every workshop that connects to it can use the tool.
  if (manifest.connections.includes("splunk.rest")) prerequisites.push(SPLUNKCTL);

  const setup: CheckRow[] = [];
  if (manifest.data) {
    const count = manifest.data.indexes.length;
    setup.push({ id: "setup:indexes", title: `Create ${count} indexes`, doing: "Creating" });
    setup.push({ id: "setup:hec", title: "Create a HEC token", doing: "Creating" });
    setup.push({ id: "setup:data", title: "Load the sample data", doing: "Loading" });
  }
  if (manifest.guidance) setup.push({ id: "setup:guidance", title: "Load the workshop guidance", doing: "Loading" });
  manifest.checks.forEach((c, i) => setup.push({ id: `check:${i}`, title: c.title, doing: "Checking" }));

  return [
    { id: "endpoints", title: "Endpoints", rows: endpoints },
    { id: "prerequisites", title: "Splunk prerequisites", rows: prerequisites },
    { id: "setup", title: "Workshop setup", rows: setup },
  ];
}

const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];

export function setupSummary(manifest: WorkshopManifest) {
  const count = manifest.data?.indexes.length ?? 0;
  return count
    ? `Setup creates ${WORDS[count] ?? count} indexes and a HEC token, loads sample data and guidance, then verifies the workshop.`
    : "Setup loads the workshop guidance, then verifies the workshop.";
}
