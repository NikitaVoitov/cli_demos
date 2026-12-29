// Builds dist/mcpb (the runner as Claude Desktop installs it) and packs dist/splunk-workshop-runner.mcpb.
//   WORKSHOP_HUB=https://<hub> node scripts/pack.mjs     the site the runner reads workshops from; default: local dev
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const root = path.resolve(import.meta.dirname, "..");
const server = path.join(root, "server");
const out = path.join(root, "dist/mcpb");
const hub = process.env.WORKSHOP_HUB || "http://localhost:5173";
const { build } = createRequire(path.join(server, "package.json"))("esbuild");
const version = /RUNNER_VERSION = "([^"]+)"/.exec(readFileSync(path.join(root, "shared/version.ts"), "utf8"))[1];

const view = path.join(root, "ui/dist/index.html");
if (!existsSync(view)) throw new Error("ui/dist is missing: run `npm run build --prefix ui` first");
rmSync(out, { recursive: true, force: true });
mkdirSync(path.join(out, "server"), { recursive: true });

await build({
  entryPoints: [path.join(server, "src/index.ts")],
  outfile: path.join(out, "server/index.js"),
  bundle: true,
  platform: "node",
  target: "node20",
  format: "esm",
  external: ["@napi-rs/keyring"],
  define: { __HUB_URL__: JSON.stringify(hub) },
  // undici and ajv are CommonJS and call require().
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  logLevel: "warning",
});
cpSync(view, path.join(out, "server/wizard.html"));
writeFileSync(path.join(out, "package.json"), JSON.stringify({ name: "splunk-workshop-runner", version, type: "module" }));

// The keychain library is native: ship the builds for every platform the manifest lists, on both processor types.
const keyring = path.join(server, "node_modules/@napi-rs/keyring");
const keyringVersion = JSON.parse(readFileSync(path.join(keyring, "package.json"), "utf8")).version;
const modules = path.join(out, "node_modules/@napi-rs");
mkdirSync(modules, { recursive: true });
cpSync(keyring, path.join(modules, "keyring"), { recursive: true });
const cache = path.join(root, "dist/.native");
mkdirSync(cache, { recursive: true });
for (const platform of ["darwin-arm64", "darwin-x64", "win32-x64-msvc", "win32-arm64-msvc"]) {
  const tarball = path.join(cache, `napi-rs-keyring-${platform}-${keyringVersion}.tgz`);
  if (!existsSync(tarball)) execFileSync("npm", ["pack", `@napi-rs/keyring-${platform}@${keyringVersion}`, "--pack-destination", cache, "--silent"]);
  const target = path.join(modules, `keyring-${platform}`);
  mkdirSync(target, { recursive: true });
  execFileSync("tar", ["-xzf", tarball, "-C", target, "--strip-components=1"]);
}

const manifest = JSON.parse(readFileSync(path.join(root, "mcpb/manifest.json"), "utf8"));
for (const file of ["mcpb/icon.png", "LICENSE"]) cpSync(path.join(root, file), path.join(out, path.basename(file)));

// The tool list on the extension's page comes from the built server, so it can't go out of date.
const require = createRequire(path.join(server, "package.json"));
const { Client } = await import(pathToFileURL(require.resolve("@modelcontextprotocol/client")));
const { StdioClientTransport } = await import(pathToFileURL(require.resolve("@modelcontextprotocol/client/stdio")));
const client = new Client({ name: "pack", version }, { versionNegotiation: { mode: "legacy" } });
await client.connect(
  new StdioClientTransport({
    command: process.execPath,
    args: [path.join(out, "server/index.js")],
    stderr: "ignore",
    env: { ...process.env, WORKSHOP_HOME: path.join(root, "dist/.home"), WORKSHOP_SECRETS: "memory", WORKSHOP_BROWSER: "none" },
  }),
);
const tools = (await client.listTools()).tools
  .filter((t) => !t._meta?.ui?.visibility || t._meta.ui.visibility.includes("model"))
  .map((t) => ({ name: t.name, description: t.title }));
await client.close();
writeFileSync(path.join(out, "manifest.json"), JSON.stringify({ ...manifest, version, tools }, null, 2));
if (!process.argv.includes("--no-pack")) {
  const cli = path.join(server, "node_modules/@anthropic-ai/mcpb/dist/cli/cli.js");
  execFileSync(process.execPath, [cli, "validate", path.join(out, "manifest.json")], { stdio: "inherit" });
  execFileSync(process.execPath, [cli, "pack", out, path.join(root, "dist/splunk-workshop-runner.mcpb")], { stdio: ["ignore", "ignore", "inherit"] });
  console.log(`dist/splunk-workshop-runner.mcpb ${version}, workshops from ${hub}`);
}
