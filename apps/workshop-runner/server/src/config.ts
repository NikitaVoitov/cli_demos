import { homedir } from "node:os";
import path from "node:path";

declare const __HUB_URL__: string;

const home = process.env.WORKSHOP_HOME;
/** Downloaded workshops, progress, and the connection without its secrets. */
export const HOME =
  home && !home.includes("${") ? path.resolve(home.replace(/^~(?=$|\/)/, homedir())) : path.join(homedir(), "SplunkWorkshops");

/** Where the catalog comes from. Fixed when the runner is packed; WORKSHOP_HUB_URL overrides it for authors. */
export const HUB = (process.env.WORKSHOP_HUB_URL || __HUB_URL__).replace(/\/$/, "");

/** Splunk's Admin Config Service. Only tests change it. */
export const ACS = (process.env.WORKSHOP_ACS_URL || "https://admin.splunk.com").replace(/\/$/, "");

/** Tests shorten the waits for new indexes and tokens. */
export const WAIT_SCALE = Number(process.env.WORKSHOP_WAIT_SCALE || 1);

export const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms * WAIT_SCALE));

/** The program that opens a web page. "none" turns it off, for tests and packing. */
export const BROWSER = process.env.WORKSHOP_BROWSER;
