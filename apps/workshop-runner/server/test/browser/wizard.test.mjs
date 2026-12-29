// The packed wizard in a real browser, in a chat page that behaves like Claude (host.mjs), against a mock Splunk.
//   npm run test:wizard          needs the browser once: server/node_modules/.bin/playwright install chromium
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { startHost } from "../host.mjs";
import { sharedSkills } from "../runner.mjs";

/** Screenshots go here when it is set. */
const SHOTS = process.env.WIZARD_SHOTS;
let browser;
before(async () => (browser = await chromium.launch()));
after(async () => (await browser.close(), (await sharedSkills()).close()));

async function open(t, query = "", viewport = { width: 1440, height: 900 }) {
  const host = await startHost({ port: 0 });
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  t.after(async () => (await page.close(), await host.close()));
  await page.goto(host.url + query);
  /** The nth view a tool opened. */
  const view = (tool = "workshop_start", n = 0) => page.locator(`iframe[name="${tool}"]`).nth(n).contentFrame();
  const show = (tool) => page.evaluate(([name, id]) => window.show(name, { workshop: id }), [tool, new URL(host.url).searchParams.get("id")]);
  const inPanel = async (tool = "workshop_start", n = 0) => /panel/.test((await page.locator(`iframe[name="${tool}"]`).nth(n).getAttribute("class")) ?? "");
  const shot = async (name) => SHOTS && (mkdirSync(SHOTS, { recursive: true }), await page.screenshot({ path: path.join(SHOTS, `${name}.png`) }));
  return { ...host, page, errors, view, show, inPanel, shot };
}
const button = (view, name) => view.getByRole("button", { name });
const heading = (view, name) => view.getByRole("heading", { name });

/** Connects and loads the workshop without the form. */
async function setUp({ runner, splunk }) {
  const saved = await runner.call("wizard_save_connection", { deployment: "cloud", values: splunk.values() });
  assert.ok(!saved.isError, saved.text);
  await runner.job("check");
  assert.equal((await runner.job("setup")).unlocked, true);
}

test("the visitor connects, sets up, goes through the steps, and cleans up", async (t) => {
  const { page, view, inPanel, splunk, errors, shot } = await open(t);
  const guide = view();
  await button(guide, "Get started").click();
  assert.ok(await inPanel(), "the guide opens next to the chat");
  await shot("1-get-ready");

  await button(guide, "Show all connection settings").click();
  const values = splunk.values();
  const labels = { webUrl: "Splunk Web URL", restToken: "Splunk token", stack: "Stack name", mcpUrl: "MCP server URL", mcpToken: "MCP token", restUrl: "REST API URL", hecUrl: "HEC URL" };
  for (const [key, label] of Object.entries(labels)) await guide.getByLabel(label).fill(values[key]);
  await button(guide, "Check connections").click();
  await button(guide, "Set up workshop").click({ timeout: 20_000 });
  await heading(guide, "Ready to run").waitFor({ timeout: 20_000 });
  await guide.locator("footer").getByRole("button", { name: "Run workshop" }).click();

  // Help and an edited prompt belong to their step.
  await guide.getByText("STEP 1 OF").waitFor();
  await shot("2-step");
  await button(guide, "Hint").click();
  await button(guide, "Show answer").click();
  await button(guide, "Edit prompt").click();
  await guide.getByRole("textbox", { name: "Suggested prompt" }).fill("My own question");
  await button(guide, "Ask Claude").click();
  await page.waitForFunction(() => window.sent.includes("My own question"));
  await button(guide, "Mark done").click();
  await guide.getByText("STEP 2 OF").waitFor();
  assert.equal(await guide.getByText("My own question").count(), 0);
  await button(guide, "Hint").waitFor();
  await button(guide, "Show answer").waitFor();
  assert.equal(await guide.locator(".detail").evaluate((e) => e === document.activeElement), true, "the keyboard follows to the new step");

  await button(guide, "Clean up").click();
  await button(guide, "Confirm cleanup").click();
  await button(guide, "Get started").waitFor({ timeout: 20_000 });
  assert.deepEqual([...splunk.state.indexes.keys()], ["main"]);
  assert.deepEqual(errors, []);
});

test("only the newest guide and the newest step card stay active", async (t) => {
  const host = await open(t);
  const { page, view, show, inPanel, errors, shot } = host;
  await setUp(host);
  await button(view(), "Get ready").waitFor();

  // The step card stays in the chat and leaves the guide alone.
  await show("workshop_show_step");
  const card = view("workshop_show_step");
  await button(card, "Open lab guide").waitFor();
  assert.deepEqual([await inPanel(), await inPanel("workshop_show_step")], [true, false]);
  await button(view(), "Get ready").waitFor();
  await shot("3-guide-and-card");
  await button(card, "Open lab guide").click();
  await page.waitForFunction(() => window.sent.includes("Open the workshop guide."));

  await show("workshop_show_step");
  await button(view("workshop_show_step", 1), "Open lab guide").waitFor();
  await heading(card, "The workshop continues in a newer view").waitFor();

  await show("workshop_show_guide");
  const newest = view("workshop_show_guide");
  await button(newest, "Mark done").waitFor();
  await heading(view(), "The workshop continues in a newer view").waitFor();
  assert.deepEqual([await inPanel(), await inPanel("workshop_show_guide")], [false, true], "the new guide takes the panel");
  await button(view("workshop_show_step", 1), "Open lab guide").waitFor();
  await shot("4-newer-guide");

  // A replaced view neither asks for the progress nor tells Claude anything.
  const calls = [];
  page.on("request", (request) => request.url().endsWith("/call") && calls.push(request.postDataJSON().name));
  await page.evaluate(() => (window.context.length = 0));
  await button(newest, "Mark done").click();
  await newest.getByText("STEP 2 OF").waitFor();
  await page.waitForTimeout(9_000);
  const polls = calls.filter((name) => name === "wizard_get_progress").length;
  assert.ok(polls >= 2 && polls <= 6, `${polls} polls in 9 seconds from one guide and one card`);
  assert.deepEqual([...new Set((await page.evaluate(() => window.context)).map((c) => c.view))], ["workshop_show_guide"]);

  // The visitor can still choose the older one.
  await button(view(), "Continue here instead").click();
  await view().getByText("STEP 2 OF").waitFor();
  await heading(newest, "The workshop continues in a newer view").waitFor();
  assert.deepEqual(errors, []);
});

test("the step card can mark the step done, and the guide follows", async (t) => {
  const host = await open(t);
  const { view, show, errors } = host;
  await setUp(host);
  await show("workshop_show_step");
  const card = view("workshop_show_step");
  await heading(card, /./).first().waitFor();
  await card.getByText("STEP 1 OF").waitFor();
  // Before Claude has worked on the step, asking is the main action.
  assert.match(await button(card, "Ask Claude").getAttribute("class"), /solid/);
  assert.match(await button(card, "Mark done").getAttribute("class"), /hollow/);
  await button(card, "Mark done").click();
  await card.getByText("STEP 2 OF").waitFor();
  // The progress is saved, so a guide opened afterwards is on the same step.
  await show("workshop_show_guide");
  await view("workshop_show_guide").getByText("STEP 2 OF").waitFor();
  assert.deepEqual(errors, []);
});

test("a chat without the panel shows the guide in the chat, without a button that does nothing", async (t) => {
  const { view, inPanel } = await open(t, "&panel=no");
  await button(view(), "Get started").waitFor();
  assert.equal(await inPanel(), false);
  assert.equal(await button(view(), /Expand workshop|Inline view/).count(), 0);
});

test("the guide can move between the panel and the chat", async (t) => {
  const { view, inPanel } = await open(t);
  await button(view(), "Inline view").click();
  await button(view(), "Expand workshop").waitFor();
  assert.equal(await inPanel(), false);
  await button(view(), "Expand workshop").click();
  await button(view(), "Inline view").waitFor();
  assert.equal(await inPanel(), true);
});

test("an error while drawing says so, and the visitor can try again", async (t) => {
  const host = await open(t);
  const { page, view, shot } = host;
  await setUp(host);
  await button(view(), "Get ready").waitFor();
  await page.route("**/call", async (route) => {
    const reply = await (await route.fetch()).json();
    if (reply.structuredContent?.rows) reply.structuredContent.steps = null;
    await route.fulfill({ json: reply });
  });
  await heading(view(), "The wizard stopped working").waitFor({ timeout: 10_000 });
  await shot("5-error");
  await page.unroute("**/call");
  await button(view(), "Try again").click();
  await button(view(), "Get ready").waitFor();
});

test("the guide and the card fit their narrowest places", async (t) => {
  const host = await open(t, "&panelWidth=320&width=360", { width: 900, height: 900 });
  const { view, show, shot } = host;
  await setUp(host);
  await show("workshop_show_step");
  await show("workshop_show_guide");
  await button(view("workshop_show_guide"), "Mark done").waitFor();
  await shot("6-narrow");
  for (const tool of ["workshop_show_guide", "workshop_show_step"]) {
    const extra = await view(tool).locator("body").evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(extra <= 0, `${tool} is ${extra}px too wide`);
  }
});
