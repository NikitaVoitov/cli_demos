import type { ReactNode } from "react";
import { Maximize2, Send } from "lucide-react";
import type { Step } from "../../../shared/types";
import { Claude } from "./Story";

/** The current step in short, at the bottom of the chat. */
export default function StepCard({
  steps,
  current,
  activity,
  message,
  ask,
  openGuide,
}: {
  steps: Step[];
  current: number;
  activity: ReactNode;
  message: ReactNode;
  ask: (prompt: string) => void;
  openGuide: () => void;
}) {
  const step = steps[current];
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
        <button className="solid" onClick={() => ask(step.prompt)}>
          <Send />
          Ask Claude
        </button>
        <button className="hollow" onClick={openGuide}>
          <Maximize2 />
          Open lab guide
        </button>
      </div>
      {message}
    </article>
  );
}
