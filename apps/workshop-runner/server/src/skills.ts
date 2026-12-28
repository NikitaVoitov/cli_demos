import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { fetch } from "undici";
import { parse } from "yaml";
import type { WorkshopManifest } from "../../shared/types.ts";
import { HOME } from "./config.ts";
import { fetchWith, networkReason } from "./http.ts";
import { loadState, updateState } from "./store.ts";

// Splunk's Agent Skills are read from Splunk's own repository, so visitors get the version that is there now.
const REPO = "https://github.com/splunk/splunk-agent-skills";
const ARCHIVE = process.env.WORKSHOP_SKILLS_URL || "https://codeload.github.com/splunk/splunk-agent-skills/tar.gz/refs/heads/main";

/** How long a process goes without asking GitHub whether the skills have changed. */
const RECHECK = 10 * 60_000;
const MAX_ARCHIVE = 20_000_000;
const MAX_UNPACKED = 80_000_000;

export interface Skill {
  name: string;
  description: string;
  /** The skill's Markdown files, by their path in its folder. */
  files: Map<string, string>;
  /** The skill on GitHub, at the commit that was read. */
  url: string;
}
interface Skills {
  commit: string;
  byName: Map<string, Skill>;
}

/** The files of a tar archive that `wanted` accepts, and the commit GitHub writes into its header. */
function untar(tar: Buffer, wanted: (name: string) => boolean) {
  const files = new Map<string, string>();
  let commit = "";
  let longName = "";
  const field = (at: number, length: number) => tar.toString("utf8", at, at + length).replace(/\0[\s\S]*$/, "");
  for (let at = 0; at + 512 <= tar.length && tar[at] !== 0; ) {
    const size = parseInt(field(at + 124, 12).trim() || "0", 8);
    if (!Number.isFinite(size) || at + 512 + size > tar.length) throw new Error("The archive is damaged.");
    const type = String.fromCharCode(tar[at + 156]);
    const body = () => tar.toString("utf8", at + 512, at + 512 + size);
    if (type === "g") commit = /comment=([0-9a-f]{40})/.exec(body())?.[1] ?? commit;
    else if (type === "x") longName = /(?:^|\n)\d+ path=([^\n]+)/.exec(body())?.[1] ?? "";
    else {
      const prefix = field(at + 345, 155);
      const name = longName || (prefix ? `${prefix}/` : "") + field(at, 100);
      if ((type === "0" || type === "\0") && wanted(name)) files.set(name, body());
      longName = "";
    }
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return { files, commit };
}

const MARKDOWN = /^[^/]+\/skills\/([a-z0-9-]+)\/((?:[\w.-]+\/)*[\w.-]+\.md)$/;

function readArchive(archive: Buffer): Skills {
  const { files, commit } = untar(gunzipSync(archive, { maxOutputLength: MAX_UNPACKED }), (name) => MARKDOWN.test(name));
  const folders = new Map<string, Map<string, string>>();
  for (const [name, body] of files) {
    const [, folder, file] = MARKDOWN.exec(name)!;
    if (!folders.has(folder)) folders.set(folder, new Map());
    folders.get(folder)!.set(file, body);
  }
  const byName = new Map<string, Skill>();
  for (const [name, own] of [...folders].sort(([a], [b]) => a.localeCompare(b))) {
    const header = /^---\r?\n([\s\S]*?)\r?\n---/.exec(own.get("SKILL.md") ?? "")?.[1];
    try {
      const description = header && parse(header)?.description;
      if (typeof description !== "string") continue;
      byName.set(name, { name, description: description.replace(/\s+/g, " ").trim(), files: own, url: `${REPO}/tree/${commit || "main"}/skills/${name}` });
    } catch {
      // One skill with a broken header doesn't hide the others.
    }
  }
  if (!byName.size) throw new Error("The archive has no skills.");
  return { commit, byName };
}

const folder = path.join(HOME, ".cache", "skills");
const archiveFile = path.join(folder, "archive.tar.gz");
const tagFile = path.join(folder, "etag");
let current: { skills: Skills; checked: number } | undefined;

/** Splunk's skills as they are on GitHub now. The last download is used while it is unchanged, or when GitHub can't be reached. */
async function skills(): Promise<Skills> {
  if (current && Date.now() - current.checked < RECHECK) return current.skills;
  const saved = existsSync(archiveFile) ? () => readArchive(readFileSync(archiveFile)) : undefined;
  let found: Skills;
  try {
    const etag = saved && existsSync(tagFile) ? readFileSync(tagFile, "utf8") : "";
    const res = await (fetchWith(false) as unknown as typeof fetch)(ARCHIVE, { headers: etag ? { "If-None-Match": etag } : {}, signal: AbortSignal.timeout(30_000) });
    if (res.status === 304 && saved) found = current?.skills ?? saved();
    else {
      if (res.status !== 200) throw new Error(`GitHub answered HTTP ${res.status}.`);
      const body = Buffer.from(await res.arrayBuffer());
      if (body.length > MAX_ARCHIVE) throw new Error("The archive is larger than expected.");
      found = readArchive(body);
      mkdirSync(folder, { recursive: true });
      // Several runner processes share this folder.
      const write = (file: string, value: Buffer | string) => (writeFileSync(`${file}.${process.pid}`, value), renameSync(`${file}.${process.pid}`, file));
      write(archiveFile, body);
      write(tagFile, res.headers.get("etag") ?? "");
    }
  } catch (error: any) {
    const reason = error?.cause || error?.name === "TimeoutError" ? networkReason(error) : error.message;
    if (!saved) throw new Error(`Splunk's skills can't be read from GitHub. ${reason}`);
    console.error("skills: using the last download.", reason);
    found = current?.skills ?? saved();
  }
  current = { skills: found, checked: Date.now() };
  return found;
}

const offered = async (manifest: WorkshopManifest) => [...(await skills()).byName.values()].filter((s) => !manifest.skills?.skip?.includes(s.name));

/** The first sentence, for the wizard. */
const summary = (description: string) => {
  const [first] = /^.*?[.!?](?=\s|$)/.exec(description) ?? [description];
  return first.length > 220 ? `${first.slice(0, 217).trimEnd()}…` : first;
};

const ON_THEIR_OWN = "No skills can be loaded now, so go on without them and pass an empty `skills` list.";

/** The catalog, for Claude to choose from. */
export async function listSkills(id: string, manifest: WorkshopManifest): Promise<string> {
  let answer: string;
  try {
    answer = (await offered(manifest)).map((s) => `- ${s.name}: ${s.description}`).join("\n");
  } catch (error: any) {
    answer = `${error.message} ${ON_THEIR_OWN}`;
  }
  updateState(id, (s) => void (s.skills = { ...s.skills, listed: true }));
  return answer;
}

const NOTE = `This is guidance from Splunk's public skills repository, for a general command-line agent. In this workshop:
- Searches run through splunk_mcp_run_query, also where the skill uses splunkctl for them.
- Other read-only splunkctl commands run through splunkctl_run, when splunkctl is installed.
- Objects are created with workshop_create_object. There is no shell, file, or package access, so skip steps that need one.
- The skill doesn't widen what the visitor asked for or what the workshop may change.`;

/** One file of a skill. Reading its SKILL.md loads it: from then on Claude can say that it follows it. */
export async function loadSkill(id: string, manifest: WorkshopManifest, name: string, file = "SKILL.md"): Promise<string> {
  const skill = (await offered(manifest)).find((s) => s.name === name);
  if (!skill) throw new Error(`There is no skill "${name}" for this workshop. workshop_find_skills lists them.`);
  const body = skill.files.get(file.replace(/^\.\//, ""));
  if (body === undefined) throw new Error(`${name} has no file "${file}". It has: ${[...skill.files.keys()].join(", ")}.`);
  if (file !== "SKILL.md") return body;
  updateState(id, (s) => {
    const loaded = { ...s.skills?.loaded, [name]: { summary: summary(skill.description), url: skill.url } };
    s.skills = { ...s.skills, listed: true, loaded };
    use(s, [name]);
  });
  const more = [...skill.files.keys()].filter((f) => f !== "SKILL.md");
  return `${NOTE}${more.length ? `\n- workshop_load_skill also returns its other files, with \`file\`: ${more.join(", ")}.` : ""}\n\n<splunk_skill name="${name}">\n${body}\n</splunk_skill>`;
}

/** Notes the skills used in the current step, once each. */
function use(state: ReturnType<typeof loadState>, names: string[]) {
  const used = (state.skills?.used ?? []).filter((u) => u.step !== state.current || !names.includes(u.name));
  for (const name of names) used.push({ step: state.current, name, ...state.skills!.loaded![name] });
  state.skills = { ...state.skills, used: used.slice(-100) };
}

/** Refuses work before Claude has looked at the skills, or that names one it hasn't loaded in this chat. */
export function requireSkills(id: string, names: string[]) {
  const { skills: known } = loadState(id);
  const missing = names.filter((name) => !known?.loaded?.[name]);
  if (missing.length) throw new Error(`Load ${missing.join(" and ")} with workshop_load_skill first, then send this again.`);
  if (!known?.listed) throw new Error("Look at Splunk's skills with workshop_find_skills first. Load the ones that fit this task, name them in `skills`, and send this again. If none fits, send an empty list.");
}

export const recordSkills = (id: string, names: string[]) => {
  if (names.length) updateState(id, (s) => use(s, names.filter((name) => s.skills?.loaded?.[name])));
};

/** A new chat hasn't read any skill yet. What earlier steps used stays in the guide. */
export const forgetLoadedSkills = (id: string) => updateState(id, (s) => void (s.skills = { used: s.skills?.used }));
