import tls from "node:tls";
import { sleep } from "./config.ts";
import { Agent, fetch as undiciFetch, type RequestInit } from "undici";

// Company laptops often add their own root certificates to the system store, which Node doesn't read by default.
function trustedRoots() {
  try {
    return [...new Set([...tls.getCACertificates("default"), ...tls.getCACertificates("system")])];
  } catch {
    return undefined;
  }
}

const strict = new Agent({ connect: { ca: trustedRoots(), timeout: 15_000 } });
// Used only for the visitor's own Splunk Enterprise host, after they tick "Trust this host's self-signed certificate".
const selfSigned = new Agent({ connect: { rejectUnauthorized: false, timeout: 15_000 } });

export interface Reply {
  status: number;
  text: string;
  json: any;
}

export class HttpError extends Error {
  constructor(
    message: string,
    /** The same request may work a moment later. */
    readonly brief: boolean,
    readonly slow = false,
  ) {
    super(message);
  }
}

export const BRIEF = [502, 503, 504];

/**
 * Repeats a request that only reads when a gateway answers 502, 503 or 504, or the connection drops: two more tries,
 * or one more after a timeout, so a blocked port still shows up soon.
 */
export async function patiently(send: () => Promise<Reply>): Promise<Reply> {
  for (let attempt = 1; ; attempt++) {
    try {
      const reply = await send();
      if (!BRIEF.includes(reply.status) || attempt === 3) return reply;
    } catch (error) {
      if (!(error instanceof HttpError) || !error.brief || attempt === (error.slow ? 2 : 3)) throw error;
    }
    await sleep(attempt * 1_500);
  }
}

export function fetchWith(trust: boolean) {
  return ((url: any, init: any) =>
    undiciFetch(url, { ...init, dispatcher: trust ? selfSigned : strict })) as unknown as typeof fetch;
}

/** One request. Redirects are never followed, so a token can't reach another host. */
export async function request(url: string, init: RequestInit & { trust?: boolean; timeoutMs?: number } = {}): Promise<Reply> {
  const { trust = false, timeoutMs = 30_000, ...rest } = init;
  try {
    const res = await undiciFetch(url, {
      redirect: "manual",
      ...rest,
      dispatcher: trust ? selfSigned : strict,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text();
    let json: any;
    try {
      json = JSON.parse(text);
    } catch {
      json = undefined;
    }
    return { status: res.status, text, json };
  } catch (error) {
    const slow = isTimeout(error);
    throw new HttpError(networkReason(error), slow || isDropped(error), slow);
  }
}

const codeOf = (error: any): string => error?.cause?.code ?? error?.code ?? "";
export const isTimeout = (error: any) => error?.name === "TimeoutError" || /TIMEOUT|ETIMEDOUT/.test(codeOf(error));
export const isDropped = (error: any) => /ECONNRESET|UND_ERR_SOCKET|EAI_AGAIN/.test(codeOf(error));

export const UNTRUSTED = "The server's certificate is not trusted by this machine.";

/** Says what went wrong in words a visitor can act on, without the URL or any header. */
export function networkReason(error: any): string {
  const code = codeOf(error);
  if (isTimeout(error)) return "No answer: the connection timed out. A firewall or allowlist may be blocking this machine.";
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return "The host name was not found. Check the URL.";
  if (code === "ECONNREFUSED") return "The connection was refused: nothing is listening on that port.";
  if (/CERT|SELF_SIGNED|UNABLE_TO_(VERIFY|GET)/.test(code)) return UNTRUSTED;
  if (/ERR_SSL|EPROTO/.test(code)) return "The server did not answer over HTTPS on that port.";
  if (/ECONNRESET|UND_ERR_SOCKET/.test(code)) return "The server closed the connection.";
  return `The request failed${code ? ` (${code})` : ""}.`;
}

/** Splunk's own error text, short enough for one checklist line. */
export function splunkMessage(reply: Reply): string {
  const text =
    reply.json?.messages?.[0]?.text ?? reply.json?.message ?? reply.json?.text ?? reply.json?.error?.message ?? (typeof reply.json?.error === "string" ? reply.json.error : "");
  return `HTTP ${reply.status}${text ? `: ${String(text).replace(/\s+/g, " ").slice(0, 200)}` : ""}`;
}
