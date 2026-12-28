// A stand-in for one Splunk: REST, ACS, HEC and the Splunk MCP Server on one HTTPS port. It keeps what is written.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import https from "node:https";
import { tmpdir } from "node:os";
import path from "node:path";

export const TOKENS = { rest: "rest-token", mcp: "mcp-token" };

function certificate() {
  const dir = mkdtempSync(path.join(tmpdir(), "mock-splunk-"));
  const file = (name) => path.join(dir, name);
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost,DNS:splunk.example,DNS:*.splunkcloud.com,DNS:*.teststack.splunkcloud.com", "-keyout", file("key.pem"), "-out", file("cert.pem")], { stdio: "ignore" });
  return { key: readFileSync(file("key.pem")), cert: readFileSync(file("cert.pem")), certPath: file("cert.pem") };
}

export async function mockSplunk({ cloud = true, apps, port = 0, serverName = "sh1" } = {}) {
  const state = {
    indexes: new Map([["main", { settling: 0 }]]),
    hec: new Map(),
    views: new Map(),
    events: [],
    /** Events of deleted indexes. With the fault `oldEventsReturn` they are back when the name is used again. */
    deleted: [],
    /** MCP tokens by ID, as the Splunk MCP Server creates them. */
    mcpTokens: new Map([["someone-elses", "other"]]),
    mcpTokensMade: 0,
    calls: [],
    mcpArgs: [],
    mcpBusy: 0,
    mcpBusiest: 0,
    faults: { hec503: 0, hecInvalid: 0, health502: 0, rest502: 0, mcp502: 0, view502: 0 },
    apps: apps ?? { Splunk_MCP_Server: "2.2.0", Splunk_ML_Toolkit: "6.3.0", Splunk_SA_Scientific_Python_linux_x86_64: "4.3.6" },
    capabilities: ["mcp_tool_execute", "indexes_edit", "edit_token_http"],
  };
  const { key, cert, certPath } = certificate();
  const entry = (name, content) => ({ name, content });

  function search(spl) {
    if (spl.includes("tstats")) {
      const wanted = [...spl.matchAll(/index="([^"]+)"/g)].map((m) => m[1]);
      const found = new Map();
      for (const e of state.events) if (wanted.includes(e.index)) found.set(`${e.index} ${e.sourcetype}`, (found.get(`${e.index} ${e.sourcetype}`) ?? 0) + 1);
      return [...found].map(([k, count]) => ({ index: k.split(" ")[0], sourcetype: k.split(" ")[1], count: String(count) }));
    }
    return [{ count: "50" }];
  }

  const server = https.createServer({ key, cert }, (req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const url = new URL(req.url, "https://localhost");
      // splunkctl ends its paths with a slash.
      const p = decodeURIComponent(url.pathname).replace(/(?<=.)\/$/, "");
      const auth = req.headers.authorization ?? "";
      const send = (status, value) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(typeof value === "string" ? value : JSON.stringify(value));
      };
      if (req.method !== "GET") state.calls.push(`${req.method} ${p}`);
      const missing = () => send(404, { messages: [{ type: "ERROR", text: "Not found" }] });

      if (p === "/en-US/account/login") return send(200, "<html>");
      if (p === "/services/collector/health" && state.faults.health502-- > 0) return send(502, "Bad Gateway");
      if (p === "/services/collector/health") return send(200, { text: "HEC is healthy", code: 17 });
      if (p === "/services/collector/event") {
        const token = [...state.hec.values()].find((t) => auth === `Splunk ${t.token}`);
        if (!token || state.faults.hecInvalid-- > 0) return send(403, { text: "Invalid token", code: 4 });
        if (state.faults.hec503-- > 0) return send(503, { text: "Server is busy", code: 9 });
        const events = body.split("\n").filter(Boolean).map((l) => JSON.parse(l));
        if (events.some((e) => !token.indexes.includes(e.index))) return send(400, { text: "Incorrect index", code: 7 });
        state.events.push(...events);
        return send(200, { text: "Success", code: 0 });
      }
      if (p === "/services/mcp" && state.faults.mcp502-- > 0) return send(502, "Bad Gateway");
      if (p === "/services/mcp") {
        if (![TOKENS.mcp, ...state.mcpTokens.values()].some((t) => auth === `Bearer ${t}`)) return send(401, { jsonrpc: "2.0", id: 1, error: { code: -32600, message: "Authentication failed: encrypted token required" } });
        if (req.method !== "POST") return send(405, {});
        const message = JSON.parse(body);
        if (message.id === undefined) return res.writeHead(202).end();
        const result = {
          initialize: { protocolVersion: "2025-11-25", capabilities: { tools: {} }, serverInfo: { name: "Splunk_MCP_Server", version: "2.2.0" } },
          "tools/list": { tools: [{ name: "splunk_run_query", inputSchema: { type: "object" } }] },
          "tools/call": { content: [{ type: "text", text: message.params?.arguments?.query?.includes("BIG") ? JSON.stringify({ results: Array.from({ length: 5000 }, (_, n) => ({ n, text: "x".repeat(60) })), truncated: false }) : `rows for ${message.params?.arguments?.query}` }] },
        }[message.method];
        if (message.method !== "tools/call") return send(200, { jsonrpc: "2.0", id: message.id, result });
        state.mcpArgs.push(message.params.arguments);
        state.mcpBusiest = Math.max(state.mcpBusiest, ++state.mcpBusy);
        return setTimeout(() => (state.mcpBusy--, send(200, { jsonrpc: "2.0", id: message.id, result })), 30);
      }

      if (auth !== `Bearer ${TOKENS.rest}`) return send(401, { messages: [{ type: "WARN", text: "call not properly authenticated" }] });
      if (state.faults.rest502-- > 0) return send(502, "Bad Gateway");
      const form = new URLSearchParams(body);
      const acs = /^\/teststack\/adminconfig\/v2(.*)$/.exec(p);
      if (/^\/[^/]+\/adminconfig\//.test(p) && !acs) return send(404, { code: "404-stack-not-found", message: "stack not found" });
      if (acs) {
        const [, kind, name] = /^\/(indexes|inputs\/http-event-collectors)(?:\/(.+))?$/.exec(acs[1]) ?? [];
        const store = kind === "indexes" ? state.indexes : state.hec;
        const show = (n) => (kind === "indexes" ? { name: n } : { "http-event-collector": { spec: { name: n }, token: state.hec.get(n).token } });
        if (req.method === "GET" && !name) return setTimeout(() => send(200, []), state.faults.acsDelay ?? 0);
        if (req.method === "GET") {
          const item = store.get(name);
          // A new index takes a few polls to appear, as it does on Splunk Cloud.
          return item && item.settling-- <= 0 ? send(200, show(name)) : send(404, { code: "404-object-not-found", message: "not found" });
        }
        if (req.method === "DELETE") {
          if (kind === "indexes") {
            state.deleted.push(...state.events.filter((e) => e.index === name));
            state.events = state.events.filter((e) => e.index !== name);
          }
          return store.delete(name) ? send(202, {}) : missing();
        }
        const value = JSON.parse(body);
        if (kind !== "indexes" && state.faults.refuseHec) return send(403, { code: "403-forbidden", message: "not allowed" });
        if (kind === "indexes" && state.faults.oldEventsReturn) state.events.push(...state.deleted.filter((e) => e.index === value.name));
        if (kind === "indexes") state.indexes.set(value.name, { settling: 2, days: value.searchableDays });
        else state.hec.set(value.name, { token: `hec-${value.name}`, indexes: value.allowedIndexes, settling: 1 });
        return send(202, {});
      }

      const mcpToken = /^\/services\/mcp_token\/tokens(?:\/(.+))?$/.exec(p);
      if (mcpToken) {
        if (req.method === "GET") return send(200, { count: state.mcpTokens.size, tokens: [...state.mcpTokens.keys()].map((token_id) => ({ token_id })) });
        if (req.method === "DELETE") return state.mcpTokens.delete(mcpToken[1]) ? send(200, { status: "mcp_token_deleted" }) : missing();
        if (state.faults.refuseMcpToken) return send(403, { error: "no encryption key" });
        const { name, expires_on } = JSON.parse(body);
        if (!name || !/^\+\d+d$/.test(expires_on)) return send(400, { error: "bad request" });
        const n = ++state.mcpTokensMade;
        state.mcpTokens.set(`id/${n}`, `made-mcp-token-${n}`);
        return send(200, { token: `made-mcp-token-${n}` });
      }
      if (p === "/services/server/info") return send(200, { entry: [entry("server-info", { version: "10.8.0", serverName, instance_type: cloud ? "cloud" : undefined, isFree: false })] });
      if (p === "/services/apps/local") return send(200, { entry: Object.entries(state.apps).map(([n, version]) => entry(n, { version, disabled: false })) });
      if (p === "/services/authentication/current-context") return send(200, { entry: [entry("context", { capabilities: state.capabilities, roles: ["sc_admin"] })] });
      if (p === "/services/admin/token-auth/tokens_auth") return send(200, { entry: [entry("tokens_auth", { disabled: false })] });
      if (p === "/services/search/jobs") return send(200, { results: search(form.get("search")), messages: [] });

      const index = /^\/services\/data\/indexes(?:\/(.+))?$/.exec(p);
      if (index) {
        const [, name] = index;
        if (req.method === "POST") return state.indexes.set(form.get("name"), { settling: 0 }), send(201, {});
        if (req.method === "DELETE") state.events = state.events.filter((e) => e.index !== name);
        if (req.method === "DELETE") return state.indexes.delete(name) ? send(200, {}) : missing();
        return state.indexes.has(name) ? send(200, { entry: [entry(name, {})] }) : missing();
      }
      const input = /^\/servicesNS\/nobody\/splunk_httpinput\/data\/inputs\/http(?:\/http:\/\/(.+))?$/.exec(p);
      if (input) {
        const name = input[1] ?? form.get("name");
        if (req.method === "POST") return state.hec.set(name, { token: `hec-${name}`, indexes: form.get("indexes").split(",") }), send(201, {});
        if (req.method === "DELETE") return state.hec.delete(name) ? send(200, {}) : missing();
        return state.hec.has(name) ? send(200, { entry: [entry(name, { token: state.hec.get(name).token })] }) : missing();
      }
      const view = /^\/servicesNS\/nobody\/search\/data\/ui\/views(?:\/(.+))?$/.exec(p);
      if (view) {
        const name = view[1] ?? form.get("name");
        if (req.method === "POST") return state.views.set(name, form.get("eai:data")), state.faults.view502-- > 0 ? send(502, "Bad Gateway") : send(200, {});
        if (req.method === "DELETE") return state.views.delete(name) ? send(200, {}) : missing();
        return state.views.has(name) ? send(200, { entry: [entry(name, { "eai:data": state.views.get(name) })] }) : missing();
      }
      missing();
    });
  });
  await new Promise((done) => server.listen(port, "localhost", done));
  const base = `https://localhost:${server.address().port}`;
  const values = (extra = {}) => ({
    webUrl: base,
    mcpUrl: `${base}/services/mcp`,
    mcpToken: TOKENS.mcp,
    restUrl: base,
    restToken: TOKENS.rest,
    hecUrl: base,
    ...(cloud ? { stack: "teststack" } : { trustTls: "true" }),
    ...extra,
  });
  return { base, state, certPath, values, close: () => new Promise((done) => (server.closeAllConnections(), server.close(done))) };
}
