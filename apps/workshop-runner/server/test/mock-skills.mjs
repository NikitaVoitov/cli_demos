// Stands in for Splunk's skills repository on GitHub: the archive of its main branch, with an ETag.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";

const skill = (name, description, body = "Follow these steps.") => `---\nname: ${name}\ndescription: ${description}\nlicense: Apache-2.0\n---\n\n# ${name}\n\n${body}\n`;

export async function mockSkills() {
  const repo = mkdtempSync(path.join(tmpdir(), "skills-"));
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: repo }).toString().trim();
  const state = { archive: undefined, commit: "", requests: [], down: false };
  const add = (file, text) => (mkdirSync(path.dirname(path.join(repo, file)), { recursive: true }), writeFileSync(path.join(repo, file), text));
  const publish = () => {
    git("add", "-A");
    git("commit", "-qm", "change");
    state.commit = git("rev-parse", "HEAD");
    execFileSync("git", ["archive", "--format=tar.gz", "--prefix=splunk-agent-skills-main/", "-o", path.join(repo, ".git/archive.tar.gz"), "HEAD"], { cwd: repo });
    state.archive = readFileSync(path.join(repo, ".git/archive.tar.gz"));
  };
  git("init", "-q");
  add("README.md", "Skills");
  add("skills/splunk-search/SKILL.md", skill("splunk-search", "Run bounded searches. Use it for evidence.", "Use splunkctl search."));
  add(`skills/slow-search/SKILL.md`, skill("slow-search", '"Tune one search: find what is slow."'));
  add(`skills/slow-search/references/${"long-".repeat(20)}name.md`, "A long path");
  add("skills/slow-search/tools/run.py", "print('not text for Claude')");
  add("skills/custom-visualization-builder/SKILL.md", skill("custom-visualization-builder", "Build charts."));
  add("skills/broken/SKILL.md", "---\ndescription: [\n---\n");
  publish();
  const server = http.createServer((req, res) => {
    const etag = `"${state.commit}"`;
    if (state.down) return res.writeHead(503).end();
    const same = req.headers["if-none-match"] === etag;
    state.requests.push(same ? 304 : 200);
    res.writeHead(same ? 304 : 200, { ETag: etag }).end(same ? undefined : state.archive);
  });
  await new Promise((done) => server.listen(0, "localhost", done));
  return { state, add, publish, skill, url: `http://localhost:${server.address().port}/main.tar.gz`, close: () => (server.closeAllConnections(), server.close()) };
}
