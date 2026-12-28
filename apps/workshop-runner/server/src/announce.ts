import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { RUNNER_VERSION } from "../../shared/version.ts";
import { BROWSER, HOME, HUB } from "./config.ts";
import { catalog } from "./hub.ts";

const OPENERS: Partial<Record<NodeJS.Platform, [string, string[]]>> = {
  darwin: ["/usr/bin/open", []],
  win32: ["rundll32", ["url.dll,FileProtocolHandler"]],
};

/**
 * Tells the demo site that this version is installed, by opening it once in the visitor's browser. The site can't see
 * Claude's extensions, and Claude Desktop starts an extension right after the install, so this brings the visitor back
 * to the demo with its Start workshop button ready.
 */
export async function announceInstall() {
  if (BROWSER === "none") return;
  const [program, args] = BROWSER ? [BROWSER, []] : (OPENERS[process.platform] ?? []);
  if (!program) return;
  try {
    // Not reachable: the next start tries again.
    await catalog({ fresh: true });
    mkdirSync(HOME, { recursive: true });
    // Claude Desktop can start several processes at once. Creating the file succeeds in one of them only.
    // Each site is told on its own: a build for another site can have the same version.
    const site = createHash("sha256").update(HUB).digest("hex").slice(0, 8);
    writeFileSync(path.join(HOME, `.installed-${RUNNER_VERSION}-${site}`), "", { flag: "wx" });
  } catch {
    return;
  }
  execFile(program, [...(args ?? []), `${HUB}/?extension=${RUNNER_VERSION}`], (error) => {
    if (error) console.error("The demo site could not be opened:", error.message);
  });
}
