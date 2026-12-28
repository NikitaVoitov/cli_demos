import { request, splunkMessage } from "./http.ts";
import { secrets } from "./secrets.ts";
import { splunk, TokenRefused, type Splunk } from "./splunk.ts";
import { loadConnection, saveConnection, secretKey } from "./store.ts";

// The Splunk MCP Server only accepts tokens it encrypted itself. It creates one for a user who signs in with a regular token.

const DAY = 86_400_000;
/** How long the token works. Checking the connections replaces it in its last day. */
export const MCP_TOKEN_DAYS = 7;

async function tokens(s: Splunk, method: "GET" | "POST" | "DELETE", id = "", body?: unknown) {
  return request(`${s.url("restUrl")}/services/mcp_token/tokens${id && `/${encodeURIComponent(id)}`}?output_mode=json`, {
    method,
    headers: { Authorization: `Bearer ${await s.restToken()}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    trust: s.trust,
  });
}

async function listed(s: Splunk): Promise<string[]> {
  const reply = await tokens(s, "GET");
  return (reply.json?.tokens ?? []).map((t: any) => String(t.token_id));
}

/** Creates an MCP token. Splunk returns the token without its ID, so the ID is the one that wasn't there before. */
async function issue(s: Splunk) {
  const before = await listed(s);
  const expires = new Date(Date.now() + MCP_TOKEN_DAYS * DAY).toISOString();
  const reply = await tokens(s, "POST", "", { name: "Splunk Workshop Runner", expires_on: `+${MCP_TOKEN_DAYS}d` });
  const token = reply.json?.token;
  if (reply.status >= 300 || typeof token !== "string") throw new Error(splunkMessage(reply));
  const added = (await listed(s).catch(() => [])).filter((id) => !before.includes(id));
  return { token, issued: { id: added.length === 1 ? added[0] : undefined, expires } };
}

/** Makes sure there is an MCP token that works, creating one with the visitor's Splunk token if needed. */
export async function ensureMcpToken(id: string) {
  const s = splunk(id);
  const { saved, issued } = loadConnection(id);
  if (saved.includes("mcpToken") && !(issued && Date.parse(issued.expires) - Date.now() < DAY)) {
    try {
      await s.listTools();
      return;
    } catch (error) {
      // Another problem isn't solved by a new token; the check reports it.
      if (!(error instanceof TokenRefused)) return;
    }
  }
  try {
    const made = await issue(s);
    await deleteIssued(id);
    secrets.set(secretKey(id, "mcpToken"), made.token);
    const connection = loadConnection(id);
    const { mcpToken: _, ...ask } = connection.ask ?? {};
    saveConnection(id, { ...connection, ask, issued: made.issued, saved: [...new Set([...connection.saved, "mcpToken"])] });
  } catch (error: any) {
    const connection = loadConnection(id);
    const reason = `Splunk didn't create an MCP token for you (${String(error.message).replace(/\.$/, "")}). Create one in the Splunk MCP Server app and enter it here.`;
    saveConnection(id, { ...connection, ask: { ...connection.ask, mcpToken: reason } });
  }
}

/** Deletes the MCP token the runner created, in Splunk and in the keychain. If Splunk can't be reached, the token expires by itself. */
export async function deleteIssued(id: string) {
  const { issued } = loadConnection(id);
  if (!issued) return;
  if (issued.id) await tokens(splunk(id), "DELETE", issued.id).catch((error) => console.error("The MCP token was not deleted:", error.message));
  secrets.remove(secretKey(id, "mcpToken"));
  const { issued: _, ...connection } = loadConnection(id);
  saveConnection(id, { ...connection, saved: connection.saved.filter((key) => key !== "mcpToken") });
}
