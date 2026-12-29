export type Deployment = "cloud" | "enterprise";

export type ConnectionKind =
  | "splunk"
  | "splunk.mcp"
  | "splunk.rest"
  | "splunk.acs"
  | "splunk.hec"
  | "splunk.tls";

export type ObjectiveIcon = "mcp" | "chat" | "chart" | "dashboard";

export interface SplunkLink {
  label: string;
  path: string;
}

export interface RequirementGuide {
  title: string;
  failure?: string;
  fix?: Partial<Record<Deployment, string>>;
  docs?: string;
}

export type Requirement = { guide: string; when?: Deployment } & (
  | { type: "endpoint"; connection: ConnectionKind }
  | { type: "splunk-version"; cloud?: string; enterprise?: string }
  | { type: "license-authenticated" }
  | { type: "token-auth" }
  | { type: "app"; id?: string; idPrefix?: string; min?: string }
  | { type: "capability"; all: string[] }
);

export type Check = { title: string } & (
  | { type: "spl"; search: string; expect: { field: string; op: ">" | "=" | ">="; value: number } }
  | { type: "object-absent"; kind: ObjectKind; name: string; app: string }
);

export type ObjectKind = "dashboard";

/** A file on the hub, with the checksum the runner verifies before use. */
export interface HubFile {
  url: string;
  sha256: string;
}

export interface Step {
  chapter: string;
  label: string;
  narration: string;
  prompt: string;
  lookFor: string;
  hints: string[];
  answer: string;
  splunk: SplunkLink;
  guides?: string[];
  /** Name of an entry in `writes` whose reference definition answers this step. */
  reference?: string;
}

export interface WorkshopData {
  indexes: string[];
  /** The wildcard the workshop's text uses for all its indexes, e.g. `web_*`. */
  indexPattern?: string;
  retentionDays: number;
  files: (HubFile & { index: string; sourcetype: string; source: string; expect: number })[];
  host: string;
  time: {
    field: string;
    dateFields?: string[];
    /** The dataset's day `from` becomes yesterday (UTC), `marginHours` before now at the latest. */
    anchor: { from: string; to: "yesterday-utc"; marginHours: number };
  };
  vars: Record<string, { date: "anchor"; offsetDays: number; format: "MMMM d" | "yyyy-MM-dd" }>;
  /** After this many days the story is no longer recent and has to be loaded again. */
  freshDays: number;
}

/** The published /workshops/<id>.json, built by the hub from scenarios/<id>/workshop.yaml. */
export interface WorkshopManifest {
  schema: number;
  id: string;
  title: string;
  durationMinutes: number;
  version: number;
  minRunner: string;
  environments: Deployment[];
  /** One sentence for the demo page. */
  summary: string;
  overview: {
    /** The story the workshop tells, in Claude's words. A blank line starts a new paragraph. */
    scenario: string;
    role: string;
    objectives: { icon: ObjectiveIcon; goal: string; result: string }[];
  };
  connections: ConnectionKind[];
  requirements: Requirement[];
  guides: Record<string, RequirementGuide>;
  data?: WorkshopData;
  guidance?: {
    always: string[];
    topics: Record<string, string[]>;
    files: Record<string, HubFile>;
  };
  /** Every workshop offers all of Splunk's Agent Skills, except the ones named here. */
  skills?: { skip?: string[] };
  checks: Check[];
  writes: { kind: ObjectKind; name: string; app: string; label: string; reference?: HubFile }[];
  steps: Step[];
  completion: { title: string; message: string; action: string; splunk: SplunkLink };
}

export interface Catalog {
  runner: { latest: string; minimum: string; download: string };
  workshops: (HubFile & { id: string; title: string; version: number; minRunner: string })[];
}

/** `warning`: it failed, but the workshop can do without it. `skipped`: optional, and not there. */
export type Light = "pending" | "running" | "passed" | "warning" | "failed" | "skipped";

export interface RowState {
  light: Light;
  detail?: string;
  /** What the visitor can do about a failed row besides checking again. */
  action?: "fresh-names";
  checkedAt?: string;
}

export type StepStatus = "" | "Done" | "Skipped";

/** A search Claude ran, so the visitor can run it again in Splunk. */
export interface SearchRecord {
  /** Index of the step that was current. */
  step: number;
  /** What the search finds out, in Claude's words. Searches from before runner 0.4.2 have none. */
  title?: string;
  spl: string;
  earliest: string;
  latest: string;
  app: string;
}

/** A Splunk Agent Skill Claude loaded, or followed again, in a step. */
export interface SkillRecord {
  step: number;
  name: string;
  summary: string;
  /** The skill on GitHub, at the commit Claude read. */
  url: string;
}

/** Something other than a search that Claude did in Splunk in a step. */
export interface ActionRecord {
  step: number;
  title: string;
  via: "splunkctl" | "Splunk REST API";
  /** The splunkctl command, for running it again. */
  command?: string;
}

export interface Progress {
  searches: SearchRecord[];
  skills: SkillRecord[];
  actions: ActionRecord[];
  rows: Record<string, RowState>;
  /** The background job that is running, if any. */
  job?: "check" | "setup" | "cleanup";
  /** A job that stopped for a reason no single row explains. */
  error?: string;
  /** Every check has passed once. A later failure is shown, but doesn't close the workshop. */
  unlocked: boolean;
  steps: StepStatus[];
  /** Index of the current step; the number of steps means the closing summary. */
  current: number;
  begun: boolean;
  /** Changes when text that depends on the data or on object names has to be fetched again. */
  revision: string;
}

export interface Connection {
  deployment: Deployment;
  values: Record<string, string>;
  /** Keys of the secrets in the keychain. Their values never leave the server. */
  saved: string[];
  /** Fields the runner couldn't find a value for, with the reason. The form shows them. */
  ask?: Record<string, string>;
  /** The MCP token the runner created in Splunk, and so deletes. A token the visitor entered isn't here. */
  issued?: { id?: string; expires: string };
  /** Changes when the connection is saved, so every runner process reads the tokens again. */
  stamp?: string;
}

export type ViewKind = "wizard" | "guide" | "card" | "update";

/** What a tool that opens a view tells it. */
export interface Shown {
  workshop: string;
  view: ViewKind;
  /** When it was opened. The chat keeps every view, and only the newest one of each kind stays active. */
  openedAt: number;
}

/** Everything the view needs to draw itself. */
export interface ViewData {
  manifest: WorkshopManifest;
  progress: Progress;
  connection: Connection;
  runner: { version: string; required: string; download: string; outdated: boolean };
}
