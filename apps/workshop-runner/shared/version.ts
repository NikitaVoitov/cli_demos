/** The runner's version: in the .mcpb manifest, the catalog, and each workshop's minRunner check. */
export const RUNNER_VERSION = "0.5.3";
/** Oldest runner the hub still supports. */
export const RUNNER_MINIMUM = "0.5.1";
/** Has the version in its name, so an older download is not opened by mistake. */
export const RUNNER_FILE = `splunk-workshop-runner-${RUNNER_VERSION}.mcpb`;

const parts = (version: string) => version.split(".").map((n) => parseInt(n, 10) || 0);
export function atLeast(version: string, minimum: string) {
  const [a, b] = [parts(version), parts(minimum)];
  for (let i = 0; i < b.length; i++) if ((a[i] ?? 0) !== b[i]) return (a[i] ?? 0) > b[i];
  return true;
}
