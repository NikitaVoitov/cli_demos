// The browser half of the test host: a chat page that shows the wizard in a sandboxed iframe through the MCP Apps bridge.
import { AppBridge, PostMessageTransport } from "@modelcontextprotocol/ext-apps/app-bridge";

const post = (path, body) => fetch(path, { method: "POST", body: JSON.stringify(body) }).then((r) => r.json());
const params = new URLSearchParams(location.search);
const chat = document.getElementById("chat");
const log = (kind, text) => {
  const p = document.createElement("p");
  p.className = kind;
  p.textContent = text;
  chat.append(p);
};
window.sent = [];
window.context = [];

async function show(name, args) {
  log("tool", `${name} ${JSON.stringify(args)}`);
  const [result, html] = await Promise.all([post("/call", { name, arguments: args }), fetch("/wizard.html").then((r) => r.text())]);
  const frame = document.createElement("iframe");
  frame.sandbox = "allow-scripts allow-forms";
  chat.append(frame);
  let mode = params.get("mode") || "inline";
  const context = () => ({ theme: params.get("theme") || "dark", displayMode: mode, availableDisplayModes: ["inline", "fullscreen"], platform: "desktop" });
  const bridge = new AppBridge(null, { name: "test-host", version: "0" }, { serverTools: {}, openLinks: {}, message: { text: {} }, updateModelContext: { text: {} } }, { hostContext: context() });
  bridge.oncalltool = (p) => post("/call", p);
  bridge.onmessage = async (p) => {
    const text = p.content.map((c) => c.text).join("");
    window.sent.push(text);
    log("user", text);
    return {};
  };
  bridge.onopenlink = async ({ url }) => (window.sent.push(url), log("tool", `opens ${url}`), {});
  bridge.onupdatemodelcontext = async (p) => (window.context.push(p.content?.[0]?.text), {});
  bridge.onrequestdisplaymode = async (p) => {
    mode = p.mode;
    document.body.className = mode;
    bridge.sendHostContextChange(context());
    return { mode };
  };
  bridge.onsizechange = ({ height }) => height && (frame.style.height = `${height}px`);
  bridge.oninitialized = async () => {
    await bridge.sendToolInput({ arguments: args });
    await bridge.sendToolResult(result);
  };
  await bridge.connect(new PostMessageTransport(frame.contentWindow, frame.contentWindow));
  document.body.className = mode;
  frame.srcdoc = html;
}
window.show = show;
document.body.style.setProperty("--width", `${params.get("width") || 720}px`);
show(params.get("tool") || "workshop_start", { workshop: params.get("id") });
