// Draws mcpb/icon.png (512x512, transparent corners) from the hub's vector Splunk logo, without the "by Cisco" line,
// which is unreadable at the size Claude Desktop shows. Needs the hub's Playwright; run it only when the logo changes.
import { readFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const root = path.resolve(import.meta.dirname, "..");
const hub = path.join(root, "../hub");
const { chromium } = createRequire(path.join(hub, "package.json"))("@playwright/test");
const paths = [...readFileSync(path.join(hub, "src/assets/images/splunk-by-cisco-light.svg"), "utf8").matchAll(/ d="([^"]+)"/g)].map((m) => m[1]);

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 512, height: 512 } });
await page.setContent(`<style>html,body{margin:0;background:transparent}</style>
<svg id="icon" width="512" height="512" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffb000"/><stop offset=".48" stop-color="#ff6a2b"/><stop offset="1" stop-color="#ff007f"/></linearGradient></defs>
<rect width="512" height="512" rx="104" fill="url(#g)"/><g id="logo" fill="#fff">${paths.map((d) => `<path d="${d}"/>`).join("")}</g></svg>`);
await page.evaluate(() => {
  const logo = document.getElementById("logo");
  // The "by Cisco" line is its own path, below the wordmark.
  const [word] = [...logo.children].sort((a, b) => b.getBBox().width - a.getBBox().width);
  for (const path of [...logo.children]) if (path !== word) path.remove();
  const box = word.getBBox();
  const scale = 424 / box.width;
  logo.setAttribute("transform", `translate(${256 - (box.x + box.width / 2) * scale} ${256 - (box.y + box.height / 2) * scale}) scale(${scale})`);
});
await page.locator("#icon").screenshot({ path: path.join(root, "mcpb/icon.png"), omitBackground: true });
await browser.close();
