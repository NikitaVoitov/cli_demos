import { splunkMessage, type Reply } from "./http.ts";
import type { Splunk } from "./splunk.ts";
import type { WorkshopState } from "./store.ts";

const INPUTS = "/servicesNS/nobody/splunk_httpinput/data/inputs/http";

export const hecName = (id: string, state: WorkshopState) => `workshop_${id}${state.suffix}`.replace(/[^\w-]/g, "_");

const tokenIn = (s: Splunk, reply: Reply): string | undefined =>
  s.deployment === "cloud" ? reply.json?.["http-event-collector"]?.token : reply.json?.entry?.[0]?.content?.token;

const at = (s: Splunk, name: string, method?: string) =>
  s.deployment === "cloud"
    ? s.acs(`/inputs/http-event-collectors/${name}`, undefined, method)
    : s.rest(`${INPUTS}/${encodeURIComponent(`http://${name}`)}`, undefined, method);

/** The token's value, or undefined when Splunk has no such token yet. */
export async function findHecToken(s: Splunk, name: string): Promise<string | undefined> {
  const reply = await at(s, name);
  if (reply.status === 404) return undefined;
  const token = tokenIn(s, reply);
  if (!token) throw new Error(`The HEC token ${name} can't be read. ${splunkMessage(reply)}`);
  return token;
}

export async function readHecToken(s: Splunk, name: string): Promise<string> {
  const token = await findHecToken(s, name);
  if (!token) throw new Error(`The HEC token ${name} is not in Splunk any more.`);
  return token;
}

export const createHecToken = (s: Splunk, name: string, indexes: string[]) =>
  s.deployment === "cloud"
    ? s.acs("/inputs/http-event-collectors", { name, defaultIndex: indexes[0], allowedIndexes: indexes })
    : s.rest(INPUTS, { name, index: indexes[0], indexes: indexes.join(",") });

export const deleteHecToken = (s: Splunk, name: string) => at(s, name, "DELETE");
