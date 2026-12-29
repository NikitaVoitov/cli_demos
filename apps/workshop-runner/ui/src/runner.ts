import { App } from "@modelcontextprotocol/ext-apps/app-with-deps";
import type { Connection, Progress, Shown, StepStatus, ViewData, ViewKind } from "../../shared/types";
import { RUNNER_VERSION } from "../../shared/version";
import { joinViews, type Kind, type Standing } from "./views";

export type JobKind = "check" | "setup" | "cleanup" | "fresh-names";

export interface HostState {
  dark: boolean;
  /** Next to the chat, or instead of it. */
  fullscreen: boolean;
  /** The chat can show the view there. */
  canExpand: boolean;
}

/** What the wizard needs from the runner server and from the chat it is shown in. */
export interface Runner {
  /** False in the prototype, which simulates Splunk and the chat. */
  live: boolean;
  view: ViewKind;
  host: HostState;
  onHost(listener: (host: HostState) => void): () => void;
  /** Tells whether a newer view has replaced this one, now and when it changes. */
  onSuperseded(listener: (superseded: boolean) => void): () => void;
  /** Goes on in this view, and retires the newer one. */
  takeOver(): void;
  load(): Promise<ViewData>;
  progress(): Promise<Progress>;
  /** Saves what the visitor entered. The answer has the values the runner found, and what it couldn't find. */
  saveConnection(connection: Pick<Connection, "deployment" | "values">): Promise<Connection>;
  job(kind: JobKind, forgetTokens?: boolean): Promise<Progress>;
  /** Deletes the workshop's Splunk tokens from the keychain. */
  forgetTokens(): Promise<Progress>;
  saveSteps(change: { steps?: StepStatus[]; current?: number; begun?: boolean }): Promise<Progress>;
  /** Sends a message to the chat as the visitor. */
  send(text: string): Promise<void>;
  open(url: string): Promise<void>;
  fullscreen(on: boolean): Promise<void>;
  /** Tells Claude what the wizard shows, without a message in the chat. */
  tell(text: string): void;
}

/** Connects to the host the view is shown in, and waits for the tool result that says what to show. */
export async function connectRunner(): Promise<Runner> {
  // The server marks the page of the step card.
  const kind: Kind = document.documentElement.dataset.view === "card" ? "card" : "guide";
  const app = new App(
    { name: "splunk-workshop-wizard", version: RUNNER_VERSION },
    { availableDisplayModes: kind === "card" ? ["inline"] : ["inline", "fullscreen"] },
  );
  let shown: Partial<Shown> = {};
  let refused = "";
  const result = new Promise<void>((done) => {
    // The call's input names the workshop too, for a host that doesn't repeat the result when a chat is reopened.
    app.addEventListener("toolinput", (params) => {
      shown = { workshop: params.arguments?.workshop as string | undefined, ...shown };
    });
    app.addEventListener("toolresult", (params) => {
      shown = { ...shown, ...(params.structuredContent as typeof shown) };
      const [said] = params.content ?? [];
      if (params.isError && said?.type === "text") refused = said.text;
      done();
    });
  });
  const listeners = new Set<(host: HostState) => void>();
  const read = (): HostState => {
    const context = app.getHostContext();
    return {
      dark: context?.theme === "dark",
      fullscreen: context?.displayMode === "fullscreen",
      canExpand: kind === "guide" && Boolean(context?.availableDisplayModes?.includes("fullscreen")),
    };
  };
  const inset = () => {
    const i = app.getHostContext()?.safeAreaInsets;
    if (i) document.body.style.padding = `${i.top}px ${i.right}px ${i.bottom}px ${i.left}px`;
  };
  app.addEventListener("hostcontextchanged", () => {
    inset();
    listeners.forEach((l) => l(read()));
  });
  await app.connect();
  inset();
  await Promise.race([result, new Promise((done) => setTimeout(done, 3000))]);

  if (refused) throw new Error(refused);
  if (!shown.workshop)
    throw new Error("This view doesn't know its workshop. Ask Claude to start the workshop again.");

  async function call<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
    const reply = await app.callServerTool({
      name,
      arguments: { workshop: shown.workshop, ...args },
    });
    if (reply.isError) {
      const [first] = reply.content ?? [];
      throw new Error(first?.type === "text" ? first.text : "The runner did not answer.");
    }
    return reply.structuredContent as T;
  }

  const tellClaude = (text: string) =>
    void app
      .updateModelContext({
        content: [{ type: "text", text: `${text} Workshop ID: ${shown.workshop}.` }],
      })
      .catch(() => {});
  let standing: Standing = { superseded: false, quiet: false };
  let told = "";
  const waiting = new Set<(superseded: boolean) => void>();
  // A view from before runner 0.7 has no time, so it is older than every other one.
  const own = { workshop: shown.workshop, openedAt: shown.openedAt ?? 0 };
  const views = joinViews(kind, own, (next) => {
    const speaks = standing.quiet && !next.quiet;
    standing = next;
    if (speaks && told) tellClaude(told);
    waiting.forEach((listener) => listener(next.superseded));
  });

  return {
    live: true,
    view: shown.view ?? "wizard",
    get host() {
      return read();
    },
    onHost(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    onSuperseded(listener) {
      waiting.add(listener);
      listener(standing.superseded);
      return () => waiting.delete(listener);
    },
    takeOver: views.takeOver,
    async load() {
      const data = await call<ViewData>("wizard_get_view");
      shown.workshop = data.manifest.id;
      return data;
    },
    progress: () => call<Progress>("wizard_get_progress"),
    saveConnection: ({ deployment, values }) =>
      call<Connection>("wizard_save_connection", { deployment, values }),
    job: (kind, forget = false) =>
      kind === "check"
        ? call<Progress>("wizard_run_checks")
        : kind === "cleanup"
          ? call<Progress>("wizard_clean_up", { forget_tokens: forget })
          : call<Progress>("wizard_run_setup", { separate_copy: kind === "fresh-names" }),
    forgetTokens: () => call<Progress>("wizard_forget_tokens"),
    saveSteps: (change) => call<Progress>("wizard_save_steps", change),
    async send(text) {
      const { isError } = await app.sendMessage({
        role: "user",
        content: [{ type: "text", text }],
      });
      if (isError)
        throw new Error("Claude did not take the message. Copy it into the chat instead.");
    },
    async open(url) {
      const { isError } = await app.openLink({ url });
      if (isError) throw new Error(`The link could not be opened. Open ${url} in your browser.`);
    },
    async fullscreen(on) {
      await app.requestDisplayMode({ mode: on ? "fullscreen" : "inline" });
    },
    tell(text) {
      told = text;
      if (!standing.quiet) tellClaude(text);
    },
  };
}
