import type { WorkshopManifest } from "../../../shared/types";

/** The prototype shows a workshop as the hub publishes it, with the alert day of a story that ended March 31. */
export async function prototypeManifest(): Promise<WorkshopManifest> {
  const reply = await fetch("/prototype-workshop.json");
  const text = await reply.text();
  if (!reply.ok) throw new Error(text);
  return JSON.parse(text.replaceAll("__ALERT_DAY__", "March 28"));
}
