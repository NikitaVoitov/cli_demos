import type { Connection } from "../../shared/types";

/** Example addresses, for the empty fields of the form. The prototype also connects with them. */
export const SAMPLE_VALUES: Record<string, string> = {
  webUrl: "https://example.splunkcloud.com",
  stack: "example",
  mcpUrl: "https://example.splunkcloud.com:8089/services/mcp",
  mcpToken: "demo-mcp",
  restUrl: "https://example.splunkcloud.com:8089",
  restToken: "demo-token",
  hecUrl: "https://http-inputs-example.splunkcloud.com",
};

export function sampleValues(deployment: Connection["deployment"]): Record<string, string> {
  if (deployment === "cloud") return { ...SAMPLE_VALUES };
  return Object.fromEntries(
    Object.entries(SAMPLE_VALUES).map(([k, v]) => [
      k,
      v.replace("example.splunkcloud.com", "splunk.local"),
    ]),
  );
}
