import type { SearchRecord } from "../../../shared/types";

/** Puts each command of a search on its own line, the way Splunk formats SPL. Pipes in quotes or brackets stay. */
export function formatSpl(spl: string): string {
  let quote = "";
  let depth = 0;
  let out = "";
  for (let i = 0; i < spl.length; i++) {
    const c = spl[i];
    if (c === "\\") {
      out += c + (spl[++i] ?? "");
      continue;
    }
    if (quote) quote = c === quote ? "" : quote;
    else if (c === '"' || c === "'") quote = c;
    else if (c === "[") depth++;
    else if (c === "]") depth--;
    else if (c === "|" && !depth && out.trim()) out = `${out.trimEnd()}\n`;
    out += c;
  }
  // An odd quote means the search was read wrongly, so it stays as it is.
  return quote || depth ? spl : out.trim();
}

/** The search in Splunk Web, with its time range. */
export function searchUrl(web: string, { spl, earliest, latest, app }: SearchRecord): string {
  const q = /^\s*(\||search\s)/i.test(spl) ? spl : `search ${spl}`;
  return `${web.replace(/\/+$/, "")}/en-US/app/${encodeURIComponent(app)}/search?${new URLSearchParams({ q, earliest, latest })}`;
}
