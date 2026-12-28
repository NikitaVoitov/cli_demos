import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { request as undiciRequest } from "undici";
import type { Catalog, HubFile, WorkshopManifest } from "../../shared/types.ts";
import { HOME, HUB } from "./config.ts";
import { networkReason } from "./http.ts";

async function get(url: string): Promise<{ body: Buffer; type: string }> {
  let res;
  try {
    res = await undiciRequest(HUB + url, { headersTimeout: 20_000, bodyTimeout: 60_000 });
  } catch (error) {
    throw new Error(`The demo site (${HUB}) can't be reached. ${networkReason(error)}`);
  }
  const body = Buffer.from(await res.body.arrayBuffer());
  if (res.statusCode !== 200) throw new Error(`The demo site answered HTTP ${res.statusCode} for ${url}.`);
  return { body, type: String(res.headers["content-type"] ?? "") };
}

const digest = (body: Buffer) => createHash("sha256").update(body).digest("hex");
const cached = (url: string) => path.join(HOME, ".cache", url.replace(/^\/workshops\//, ""));

/** A file from the hub, or the copy in the workshop folder when it is the same one. */
export async function hubFile(file: HubFile): Promise<Buffer> {
  // Published URLs only: a path that climbs out of the cache is never written.
  if (!/^\/workshops\/[\w./-]+$/.test(file.url) || file.url.includes("..")) throw new Error(`Unexpected file ${file.url}`);
  const local = cached(file.url);
  if (existsSync(local)) {
    const body = readFileSync(local);
    if (digest(body) === file.sha256) return body;
  }
  const { body } = await get(file.url);
  if (digest(body) !== file.sha256) throw new Error(`${file.url} doesn't match its checksum.`);
  mkdirSync(path.dirname(local), { recursive: true });
  writeFileSync(local, body);
  return body;
}

/** The list of workshops. `fresh` refuses the saved copy that is used when the site can't be reached. */
export async function catalog({ fresh = false } = {}): Promise<Catalog> {
  const local = path.join(HOME, ".cache", "index.json");
  try {
    const { body, type } = await get("/workshops/index.json");
    // The hub answers unknown paths with its own page.
    if (!type.includes("json")) throw new Error(`${HUB} has no workshop catalog.`);
    const value = JSON.parse(body.toString()) as Catalog;
    mkdirSync(path.dirname(local), { recursive: true });
    writeFileSync(local, body);
    return value;
  } catch (error) {
    // Offline: a workshop that was opened before still works.
    if (!fresh && existsSync(local)) return JSON.parse(readFileSync(local, "utf8"));
    throw error;
  }
}

/** Finds a workshop by its ID or its title. Visitors only know the title. */
export async function loadWorkshop(id: string): Promise<{ manifest: WorkshopManifest; catalog: Catalog }> {
  const list = await catalog();
  const plain = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const entry = list.workshops.find((w) => w.id === id) ?? list.workshops.find((w) => plain(w.title) === plain(id));
  if (!entry) {
    const known = list.workshops.map((w) => `"${w.title}"`).join(", ") || "none";
    throw new Error(`Workshop "${id}" was not found. Available: ${known}.`);
  }
  return { manifest: JSON.parse((await hubFile(entry)).toString()), catalog: list };
}
