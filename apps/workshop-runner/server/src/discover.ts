import { applies, CONNECTIONS } from "../../shared/kinds.ts";
import type { Connection, ConnectionKind, Deployment, WorkshopManifest } from "../../shared/types.ts";
import { ACS } from "./config.ts";
import { BRIEF, request, UNTRUSTED, type Reply } from "./http.ts";

/** Splunk Cloud's own domains; the label before one is the stack. */
const CLOUD = /([a-z0-9-]+)\.(splunkcloud(?:gc)?\.com)$/i;
const TIMEOUT = 10_000;
const INITIALIZE = JSON.stringify({
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "splunk-workshop-runner", version: "0" } },
});

const unique = (values: (string | undefined)[]) => [...new Set(values.filter((v): v is string => Boolean(v)))];

/** Splunk Web's own address, from any page the visitor copied it from. */
export function webAddress(value: string): string {
  const url = new URL(value);
  return (url.origin + url.pathname).replace(/\/([a-z]{2}[-_][A-Z]{2}|app|manager|account)(\/.*)?$/, "").replace(/\/+$/, "");
}

const hostOf = (value: string | undefined) => (value && URL.canParse(value) ? new URL(value).hostname : "");

/** Stack names worth trying. A search head can have a name of its own, such as es-<stack>, and a custom domain says nothing. */
export function stackGuesses(host: string, serverName = ""): string[] {
  const label = CLOUD.exec(host)?.[1];
  return unique([CLOUD.exec(serverName)?.[1], label, label?.replace(/^[a-z]+-/i, "")]);
}

/** Splunk Cloud names its HEC host differently per cloud provider. */
export function hecGuesses(deployment: Deployment, host: string, stack: string, serverName = ""): string[] {
  if (deployment === "enterprise") return [`https://${host}:8088`];
  const domain = (CLOUD.exec(host) ?? CLOUD.exec(serverName))?.[2] ?? "splunkcloud.com";
  return stack ? [`https://http-inputs-${stack}.${domain}`, `https://http-inputs.${stack}.${domain}`] : [];
}

/** Tries every address at once and takes the first that is right. Otherwise the first one stays, with its problem. */
async function pick(options: string[], problemWith: (option: string) => Promise<string | undefined>) {
  const problems = await Promise.all(options.map((o) => problemWith(o).catch((error: Error) => error.message)));
  const right = problems.indexOf(undefined);
  return right === -1 ? { value: options[0] ?? "", problem: problems[0] ?? "Enter it here." } : { value: options[right], problem: undefined };
}

/** A gateway that is briefly down is still the right address. */
const answers = (reply: Reply, right: boolean) => (right || BRIEF.includes(reply.status) ? undefined : `This address answered HTTP ${reply.status}, which isn't what the workshop expects there.`);

export interface Found {
  values: Record<string, string>;
  ask: Record<string, string>;
  /** Splunk accepted the token. */
  signedIn: boolean;
}

/**
 * Fills in the connection from the Splunk Web address and the Splunk token. What the visitor entered is used as it is, a
 * value that worked before is tried first, and an empty entry means "find it again". It only reads.
 */
export async function discover(manifest: WorkshopManifest, deployment: Deployment, entered: Record<string, string>, before: Connection, token: string): Promise<Found> {
  const has = (kind: ConnectionKind) => manifest.connections.includes(kind) && applies(CONNECTIONS[kind].when, deployment);
  const values = { ...entered };
  const ask: Record<string, string> = {};
  const host = hostOf(entered.webUrl);
  const known = sameSplunk(before, deployment, entered.webUrl) ? before.values : {};
  const options = (key: string, guesses: string[]) => (entered[key] ? [entered[key]] : unique([entered[key] === undefined ? known[key] : "", ...guesses]));
  const bearer = { Authorization: `Bearer ${token}` };

  if (has("splunk.tls")) values.trustTls = entered.trustTls ?? known.trustTls ?? "false";
  const trust = values.trustTls === "true";
  const get = (url: string, headers = {}) => request(url, { trust, headers, timeoutMs: TIMEOUT });
  const settle = (key: string, { value, problem }: { value: string; problem?: string }) => {
    values[key] = value;
    if (!problem) return;
    if (problem === UNTRUSTED && has("splunk.tls")) ask.trustTls = "This server's certificate isn't one your computer trusts. That is normal for a self-signed certificate. Select this if the server is yours.";
    else ask[key] = problem;
  };

  let serverName = "";
  let signedIn = false;
  if (has("splunk.rest")) {
    settle(
      "restUrl",
      await pick(options("restUrl", host ? [`https://${host}:8089`] : []), async (url) => {
        const reply = await get(`${url}/services/server/info?output_mode=json`, bearer);
        const info = reply.json?.entry?.[0]?.content;
        if (info) [serverName, signedIn] = [String(info.serverName ?? ""), true];
        return answers(reply, Boolean(info) || reply.status === 401);
      }),
    );
    // Everything else on this server has the same certificate, and no token is sent before the visitor trusts it.
    if (ask.trustTls) return { values, ask, signedIn };
  }

  const rest = values.restUrl || (host && `https://${host}:8089`);
  const web = host && entered.webUrl.startsWith("https:") ? entered.webUrl : "";
  await Promise.all([
    has("splunk.mcp") &&
      pick(options("mcpUrl", unique([rest && `${rest}/services/mcp`, web && `${web}/en-US/splunkd/__raw/services/mcp`])), async (url) => {
        const headers = { "Content-Type": "application/json", Accept: "application/json, text/event-stream" };
        const reply = await request(url, { method: "POST", headers, body: INITIALIZE, trust, timeoutMs: TIMEOUT });
        return answers(reply, [200, 401, 403].includes(reply.status));
      }).then((found) => settle("mcpUrl", found)),
    (async () => {
      if (has("splunk.acs")) {
        const found = await pick(options("stack", stackGuesses(host, serverName)), async (stack) => {
          const reply = await get(`${ACS}/${encodeURIComponent(stack)}/adminconfig/v2/inputs/http-event-collectors?count=1`, bearer);
          return reply.status === 404 ? "Splunk Cloud doesn't know a stack with this name." : undefined;
        });
        settle("stack", found);
      }
      if (has("splunk.hec")) {
        const stack = values.stack || stackGuesses(host, serverName)[0] || "";
        const found = await pick(options("hecUrl", host ? hecGuesses(deployment, host, stack, serverName) : []), async (url) => {
          const reply = await get(`${url}/services/collector/health`);
          return answers(reply, reply.json?.code !== undefined);
        });
        settle("hecUrl", found);
      }
    })(),
  ]);
  return { values, ask, signedIn };
}

/** The saved values belong to one Splunk. */
export const sameSplunk = (before: Connection, deployment: Deployment, webUrl: string | undefined) =>
  before.deployment === deployment && hostOf(before.values.webUrl) === hostOf(webUrl);
