import { ExternalLink } from "lucide-react";
import type { StepStatus, WorkshopManifest } from "../../../shared/types";
import { Claude, Learning } from "./Story";

/** After the last step: what the visitor practiced, or the steps they skipped. */
export default function Completion({
  manifest,
  status,
  openSplunk,
  jump,
}: {
  manifest: WorkshopManifest;
  status: StepStatus[];
  openSplunk: () => void;
  /** Left out in the step card, which has no other steps to go to. */
  jump?: (step: number) => void;
}) {
  const { completion, overview, steps } = manifest;
  const done = status.filter((s) => s === "Done").length;
  const complete = done === steps.length;
  return (
    <div className="stack">
      <h2>{complete ? completion.title : "End of workshop"}</h2>
      {complete && (
        <>
          <Claude>{completion.message}</Claude>
          <Learning objectives={overview.objectives} complete />
        </>
      )}
      <p>
        {done} completed · {steps.length - done} skipped
      </p>
      <div className="actions">
        {complete && (
          <button className="solid" onClick={openSplunk}>
            {completion.action} <ExternalLink />
          </button>
        )}
        {jump && (
          <button
            className={complete ? "hollow" : "solid"}
            onClick={() => jump(complete ? 0 : status.indexOf("Skipped"))}
          >
            {complete ? "Review steps" : "Revisit skipped steps"}
          </button>
        )}
      </div>
    </div>
  );
}
