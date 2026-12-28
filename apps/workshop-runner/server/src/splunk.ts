import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import type { CallToolResult } from "@modelcontextprotocol/server";
import { RUNNER_VERSION } from "../../shared/version.ts";
import { ACS, sleep } from "./config.ts";
import { BRIEF, fetchWith, isDropped, isTimeout, networkReason, patiently, request, splunkMessage, type Reply } from "./http.ts";
import { secrets } from "./secrets.ts";
import { loadConnection, secretKey } from "./store.ts";

const form = (values: Record<string, string | number>) => new URLSearchParams(Object.fromEntries(Object.entries(values).map(([k, v]) => [k, String(v)]))).toString();
const FORM = { "Content-Type": "application/x-www-form-urlencoded" };
const JSON_TYPE = { "Content-Type": "application/json" };

const isBrief = (error: any) => isTimeout(error) || isDropped(error) || BRIEF.includes(error?.status);

/** The MCP server doesn't accept the token. */
export class TokenRefused extends Error {}

/** The visitor's Splunk, through the saved connection. `discover` fills in what the visitor didn't enter. */
export function splunk(id: string) {
  const { deployment, values, saved, stamp, issued, ask = {} } = loadConnection(id);
  const secret = async (key: string) => (await secrets.get(secretKey(id, key), stamp)) ?? "";
  const trust = deployment === "enterprise" && values.trustTls === "true";
  const url = (key: string) => (values[key] ?? "").replace(/\/+$/, "");
  const bearer = async () => ({ Authorization: `Bearer ${await secret("restToken")}` });
  /** Reads the tokens before the first request, so waiting for the keychain can be shown as its own step. */
  const unlock = () => Promise.all([secret("restToken"), secret("mcpToken")]);

  // Reads are repeated after a brief failure. Writes never are: the first one may have worked.
  const reading = (body: unknown, method?: string) => !body && !method;
  const rest = (path: string, body?: Record<string, string | number>, method?: string, repeat = reading(body, method)): Promise<Reply> => {
    const send = async () => request(`${url("restUrl")}${path}${path.includes("?") ? "&" : "?"}output_mode=json`, {
      method: method ?? (body ? "POST" : "GET"),
      headers: { ...(await bearer()), ...(body && FORM) },
      body: body && form(body),
      trust,
      timeoutMs: 120_000,
    });
    return repeat ? patiently(send) : send();
  };

  const acs = (path: string, body?: unknown, method?: string): Promise<Reply> => {
    const send = async () => request(`${ACS}/${encodeURIComponent(values.stack ?? "")}/adminconfig/v2${path}`, {
      method: method ?? (body ? "POST" : "GET"),
      headers: { ...(await bearer()), ...(body ? JSON_TYPE : {}) },
      body: body ? JSON.stringify(body) : undefined,
      timeoutMs: 60_000,
    });
    return reading(body, method) ? patiently(send) : send();
  };

  /** Runs one of the runner's own searches over all time and returns its rows. They only read. */
  async function search(spl: string): Promise<Record<string, string>[]> {
    const reply = await rest("/services/search/jobs", {
      search: spl,
      exec_mode: "oneshot",
      count: 0,
      earliest_time: "0",
      latest_time: "+1d",
    }, undefined, true);
    if (reply.status !== 200) throw new Error(`The search failed. ${splunkMessage(reply)}`);
    const problem = reply.json?.messages?.find((m: any) => m.type === "ERROR" || m.type === "FATAL");
    if (problem) throw new Error(`The search failed: ${String(problem.text).slice(0, 200)}`);
    return reply.json?.results ?? [];
  }

  const hec = (token: string, events: string): Promise<Reply> =>
    request(`${url("hecUrl")}/services/collector/event`, {
      method: "POST",
      headers: { Authorization: `Splunk ${token}` },
      body: events,
      trust,
      timeoutMs: 60_000,
    });
  const hecHealth = () => patiently(() => request(`${url("hecUrl")}/services/collector/health`, { trust }));

  /** One short MCP session with the Splunk MCP Server. */
  async function mcp<T>(use: (client: Client) => Promise<T>, failed?: (error: unknown) => void): Promise<T> {
    const client = new Client({ name: "splunk-workshop-runner", version: RUNNER_VERSION }, { versionNegotiation: { mode: "legacy" } });
    const transport = new StreamableHTTPClientTransport(new URL(url("mcpUrl")), {
      requestInit: { headers: { Authorization: `Bearer ${await secret("mcpToken")}` } },
      fetch: fetchWith(trust),
    });
    try {
      await client.connect(transport);
      return await use(client);
    } catch (error: any) {
      failed?.(error);
      const text = `${error?.message ?? error}`;
      if (error?.status === 401 || error?.status === 403 || /\b401\b|\b403\b|[Aa]uthenticat|encrypted token|[Uu]nauthorized/.test(text)) {
        throw new TokenRefused(
          issued
            ? "The MCP token has expired or was deleted. Check the connections again in the wizard to create a new one."
            : "The MCP token was refused. It has to be an encrypted token created in the Splunk MCP Server app.",
        );
      }
      if (error?.status === 406) throw new Error("Splunk's gateway refused this search. It rejects some SPL written without spaces: write eval assignments as `rate = round(a / b, 2)`.");
      if (error?.status >= 400) throw new Error(`The MCP server answered HTTP ${error.status}.`);
      if (error?.cause || error?.name === "TypeError") throw new Error(networkReason(error));
      throw new Error(text.replace(/https?:\/\/\S+/g, "the MCP server").slice(0, 300));
    } finally {
      await client.close().catch(() => {});
    }
  }
  /** The MCP server's tools. Listing them is safe to repeat. */
  async function listTools() {
    for (let attempt = 1; ; attempt++) {
      let brief = false;
      try {
        return await mcp(async (client) => (await client.listTools()).tools, (error) => void (brief = isBrief(error)));
      } catch (error) {
        if (!brief || attempt === 3) throw error;
      }
      await sleep(attempt * 1_500);
    }
  }
  const callTool = (name: string, args: Record<string, unknown>) =>
    mcp((client) => client.callTool({ name, arguments: args }, { timeout: 180_000 })) as Promise<CallToolResult>;

  return { unlock, restToken: () => secret("restToken"), ask, deployment, values, connected: saved.includes("mcpToken"), trust, url, rest, acs, search, hec, hecHealth, listTools, callTool };
}

export type Splunk = ReturnType<typeof splunk>;
