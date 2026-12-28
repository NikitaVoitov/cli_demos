import type { ActionRecord, ObjectKind } from "../../shared/types.ts";
import { splunkMessage, type Reply } from "./http.ts";
import type { Splunk } from "./splunk.ts";
import { saveDashboard, showDashboard } from "./splunkctl.ts";

/** What did the work: splunkctl when it is there, or the REST API. */
export type Done = Pick<ActionRecord, "via" | "command">;
const REST: Done = { via: "Splunk REST API" };

interface ObjectApi {
  /** How a definition of this kind has to look. */
  notes: string;
  /** Reads the definition, or null when there is no such object. */
  get(splunk: Splunk, name: string, app: string): Promise<string | null>;
  /** Reads it with splunkctl. */
  show(splunk: Splunk, name: string, app: string): Promise<string>;
  /** `folder` is where splunkctl reads the definition from; without it the REST API is used. */
  save(splunk: Splunk, name: string, app: string, label: string, definition: string, exists: boolean, folder?: string): Promise<Done>;
  remove(splunk: Splunk, name: string, app: string): Promise<void>;
  /** Where the object opens in Splunk Web. */
  path(name: string, app: string): string;
}

const xml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const fail = (what: string, reply: Reply): never => {
  throw new Error(`${what} ${splunkMessage(reply)}`);
};

/** Checks a Dashboard Studio definition before Splunk stores it, because Splunk accepts broken ones. */
export function studioDefinition(text: string): any {
  let value: any;
  try {
    value = JSON.parse(text);
  } catch (error: any) {
    throw new Error(`The definition is not valid JSON: ${error.message}`);
  }
  for (const key of ["dataSources", "visualizations", "layout"]) {
    if (!value?.[key] || typeof value[key] !== "object") throw new Error(`The definition has no "${key}" object.`);
  }
  const structure = value.layout.structure ?? Object.values(value.layout.layoutDefinitions ?? {}).flatMap((l: any) => l.structure ?? []);
  if (!structure.length) throw new Error('The layout has no "structure", so no panel would show.');
  for (const { item } of structure) {
    if (item && !value.visualizations[item] && !value.inputs?.[item]) throw new Error(`The layout places "${item}", which is not in visualizations.`);
  }
  for (const [id, viz] of Object.entries<any>(value.visualizations)) {
    for (const source of Object.values<string>(viz.dataSources ?? {})) {
      if (!value.dataSources[source]) throw new Error(`Visualization "${id}" uses unknown data source "${source}".`);
    }
  }
  return value;
}

const studioJson = (data: string) => /<definition>\s*<!\[CDATA\[([\s\S]*)\]\]>\s*<\/definition>/.exec(data)?.[1].trim() ?? data;

const views = (app: string, name = "") => `/servicesNS/nobody/${encodeURIComponent(app)}/data/ui/views${name && `/${encodeURIComponent(name)}`}`;

const dashboard: ObjectApi = {
  notes: `A dashboard definition is the Dashboard Studio JSON: \`title\`, \`description\`, \`dataSources\`, \`visualizations\`, \`layout\`. The runner adds the XML wrapper.
- Splunk Web blocks \`fit\` in dashboard searches. \`| eventstats avg(x) as mu, stdev(x) as sd | where x > mu + 2 * sd\` finds outliers without it.
- Every \`ds.search\` needs a \`queryParameters\` time range (\`earliest\`, \`latest\`).
- \`splunk.singlevalue\` rounds to a whole number unless \`options.numberPrecision\` is a number, for example \`2\`.
- A grid layout has a \`structure\` entry with \`item\`, \`type: "block"\`, and \`position\` (\`x\`, \`y\`, \`w\`, \`h\`) for every visualization, on a 1440 px wide canvas.`,
  async get(splunk, name, app) {
    const reply = await splunk.rest(views(app, name));
    if (reply.status === 404) return null;
    if (reply.status !== 200) fail("The dashboard can't be read.", reply);
    return studioJson(String(reply.json?.entry?.[0]?.content?.["eai:data"] ?? ""));
  },
  show: async (splunk, name, app) => studioJson(await showDashboard(splunk, name, app)),
  async save(splunk, name, app, label, definition, exists, folder) {
    const value = studioDefinition(definition);
    // "]]>" would end the CDATA section; inside JSON it can only be in a string, where \u003e means ">".
    const body = JSON.stringify(value, null, 2).replaceAll("]]>", "]]\\u003e");
    const data = `<dashboard version="2" theme="dark">
  <label>${xml(value.title || label)}</label>
  <description>${xml(value.description ?? "")}</description>
  <definition><![CDATA[
${body}
  ]]></definition>
</dashboard>`;
    if (folder) return { via: "splunkctl", command: await saveDashboard(splunk, folder, name, app, data, exists) };
    const reply = exists
      ? await splunk.rest(views(app, name), { "eai:data": data })
      : await splunk.rest(views(app), { name, "eai:data": data });
    if (reply.status !== 200 && reply.status !== 201) fail("Splunk refused the dashboard.", reply);
    return REST;
  },
  async remove(splunk, name, app) {
    const reply = await splunk.rest(views(app, name), undefined, "DELETE");
    if (reply.status !== 200 && reply.status !== 404) fail("The dashboard can't be deleted.", reply);
  },
  path: (name, app) => `/en-US/app/${app}/${name}`,
};

/** Each kind a workshop's `writes` may use. A new kind is a runner release. */
export const OBJECTS: Record<ObjectKind, ObjectApi> = { dashboard };
