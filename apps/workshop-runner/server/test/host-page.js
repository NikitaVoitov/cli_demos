// The browser half of the test host: a chat page that shows the views in sandboxed iframes through the MCP Apps bridge.
// Like Claude, it keeps every view, gives them all one origin, and has a panel next to the chat for the ones that ask for it.
//   ?panel=no      a chat without the panel; ?theme=light, ?width=<chat width>, ?panelWidth=<panel width>, ?tool=<first tool>
import { AppBridge, PostMessageTransport } from "@modelcontextprotocol/ext-apps/app-bridge";

const post = (path, body) => fetch(path, { method: "POST", body: JSON.stringify(body) }).then((r) => r.json());
const params = new URLSearchParams(location.search);
const chat = document.getElementById("chat");
const modes = params.get("panel") === "no" ? ["inline"] : ["inline", "fullscreen"];
const log = (kind, text) => {
  const p = document.createElement("p");
  p.className = kind;
  p.textContent = text;
  chat.append(p);
};
window.sent = [];
window.context = [];

/** The view in the panel, and how to move it back to the chat. */
let panel;

async function show(name, args) {
  log("tool", `${name} ${JSON.stringify(args)}`);
  const { result, html, ui } = await post("/show", { name, arguments: args });
  const frame = document.createElement("iframe");
  frame.sandbox = "allow-scripts allow-forms allow-same-origin";
  frame.name = name;
  chat.append(frame);
  let mode = "inline";
  const context = () => ({ theme: params.get("theme") || "dark", displayMode: mode, availableDisplayModes: modes, platform: "desktop" });
  const bridge = new AppBridge(null, { name: "test-host", version: "0" }, { serverTools: {}, openLinks: {}, message: { text: {} }, updateModelContext: { text: {} } }, { hostContext: context() });
  function move(next) {
    if (!modes.includes(next) || !(ui.availableDisplayModes ?? modes).includes(next)) return mode;
    if (next === "fullscreen" && panel !== move) panel?.("inline");
    mode = next;
    panel = mode === "fullscreen" ? move : panel === move ? undefined : panel;
    frame.classList.toggle("panel", mode === "fullscreen");
    document.body.classList.toggle("open", Boolean(panel));
    bridge.sendHostContextChange(context());
    return mode;
  }
  bridge.oncalltool = (p) => post("/call", p);
  bridge.onmessage = async (p) => {
    const text = p.content.map((c) => c.text).join("");
    window.sent.push(text);
    log("user", text);
    return {};
  };
  bridge.onopenlink = async ({ url }) => (window.sent.push(url), log("tool", `opens ${url}`), {});
  bridge.onupdatemodelcontext = async (p) => (window.context.push({ view: name, text: p.content?.[0]?.text }), {});
  bridge.onrequestdisplaymode = async (p) => ({ mode: move(p.mode) });
  bridge.onsizechange = ({ height }) => height && (frame.style.height = `${height}px`);
  bridge.oninitialized = async () => {
    await bridge.sendToolInput({ arguments: args });
    await bridge.sendToolResult(result);
    if (ui.preferredDisplayMode) move(ui.preferredDisplayMode);
  };
  await bridge.connect(new PostMessageTransport(frame.contentWindow, frame.contentWindow));
  frame.srcdoc = html;
}
window.show = show;
document.body.style.setProperty("--width", `${params.get("width") || 720}px`);
document.body.style.setProperty("--panel", params.has("panelWidth") ? `${params.get("panelWidth")}px` : "50vw");
show(params.get("tool") || "workshop_start", { workshop: params.get("id") });
