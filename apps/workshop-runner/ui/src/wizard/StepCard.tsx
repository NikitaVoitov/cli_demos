import type { ReactNode } from "react";
import { Check, Maximize2, Send } from "lucide-react";
import type { Step, StepStatus } from "../../../shared/types";
import { Claude } from "./Story";

/** The current step in short, at the bottom of the chat. */
export default function StepCard({
  steps,
  current,
  activity,
  message,
  worked,
  status,
  ask,
  openGuide,
  advance,
}: {
  steps: Step[];
  current: number;
  activity: ReactNode;
  message: ReactNode;
  /** Claude has searched, used a skill, or acted in this step. */
  worked: boolean;
  status: StepStatus;
  ask: (prompt: string) => void;
  openGuide: () => void;
  advance: (status: StepStatus) => void;
}) {
  const step = steps[current];
  // One main action: ask first; once Claude has worked on the step, finish it.
  const finish = worked || status === "Done";
  const asking = (
    <button key="ask" className={finish ? "hollow" : "solid"} onClick={() => ask(step.prompt)}>
      <Send />
      Ask Claude
    </button>
  );
  const done = (
    <button key="done" className={finish ? "solid" : "hollow"} onClick={() => advance("Done")}>
      <Check />
      {status === "Done" ? "Continue" : "Mark done"}
    </button>
  );
  return (
    <article className="panel stack">
      <small>{`STEP ${current + 1} OF ${steps.length}`}</small>
      <h2>{step.label}</h2>
      <Claude>{step.narration}</Claude>
      <strong>What to look for</strong>
      <p>{step.lookFor}</p>
      {activity}
      {steps[current + 1] && <p>Next: {steps[current + 1].label}</p>}
      <div className="actions">
        {finish ? [done, asking] : [asking, done]}
        <button className="hollow" onClick={openGuide}>
          <Maximize2 />
          Open lab guide
        </button>
      </div>
      {message}
    </article>
  );
}
