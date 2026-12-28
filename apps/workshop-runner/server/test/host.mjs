// `npm run host`: the packed runner and its wizard in a browser, without Claude Desktop.
//   npm run host                 against a mock Splunk; the form's values are printed
//   npm run host -- --real       against the Splunk you enter in the form (tokens stay in memory)
import { readFileSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { build } from "esbuild";
import { mockSplunk } from "./mock-splunk.mjs";
import { ENTRY, mockHub, startRunner } from "./runner.mjs";

export async function startHost({ port = 5180, real = false, options = {}, env = {} } = {}) {
  const hub = await mockHub();
  const splunk = real ? undefined : await mockSplunk(options);
  const runner = await startRunner({ hub: hub.url, splunk, env: { ...(real && { WORKSHOP_WAIT_SCALE: "1" }), ...env } });
  const page = await build({ entryPoints: [path.join(import.meta.dirname, "host-page.js")], bundle: true, write: false, format: "esm", logLevel: "error" });
  const html = `<!doctype html><meta charset="utf-8"><title>Workshop Runner test host</title><style>
body{margin:0;background:#262624;color:#eee;font:14px system-ui}#chat{max-width:var(--width);margin:auto;padding:16px;display:flex;flex-direction:column;gap:12px}
iframe{border:0;width:100%;height:200px;border-radius:12px;background:#0c1724}p{margin:0}.tool{opacity:.55;font-size:12px}.user{align-self:end;background:#3a3a37;padding:10px 14px;border-radius:14px;max-width:80%}
.fullscreen #chat{max-width:none;padding:0}.fullscreen p{display:none}.fullscreen iframe{border-radius:0;height:100vh!important}</style><div id="chat"></div><script type="module">${page.outputFiles[0].text.replaceAll("</script", "<\\/script")}</script>`;
  const server = http.createServer((req, res) => {
    if (req.url === "/wizard.html") return res.end(readFileSync(path.join(path.dirname(ENTRY), "wizard.html")));
    if (req.url !== "/call") return res.writeHead(200, { "Content-Type": "text/html" }).end(html);
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", async () => {
      const { name, arguments: args } = JSON.parse(body);
      const { text: _, ...reply } = await runner.call(name, args);
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(reply));
    });
  });
  await new Promise((done) => server.listen(port, "localhost", done));
  return { url: `http://localhost:${port}/?id=so-12-fraud-ato-investigation`, splunk, runner, close: async () => (server.closeAllConnections(), server.close(), hub.close(), await runner.close(), await splunk?.close()) };
}

if (process.argv[1] === import.meta.filename) {
  const { url, splunk } = await startHost({ real: process.argv.includes("--real") });
  console.log(url);
  if (splunk) console.log("Connection details for the mock Splunk:", splunk.values());
}
