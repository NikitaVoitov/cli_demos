import { useState, type ReactNode } from "react";
import {
  ArrowLeft,
  BookOpen,
  Check,
  Copy,
  Eye,
  Lightbulb,
  MessageSquareText,
  Pencil,
  Send,
} from "lucide-react";
import type { Step, StepStatus } from "../../../shared/types";
import { copyText } from "../copy";
import { Claude } from "./Story";

/** One step of the guide: its prompt, what to look for, and the help the visitor asked for. */
export default function StepPanel({
  step,
  current,
  total,
  status,
  message,
  activity,
  ask,
  back,
  advance,
}: {
  step: Step;
  current: number;
  total: number;
  status: StepStatus;
  message: ReactNode;
  /** What Claude did in this step, with these buttons in the same row. */
  activity: (buttons: ReactNode) => ReactNode;
  ask: (prompt: string) => void;
  back: () => void;
  advance: (status: StepStatus) => void;
}) {
  const [prompt, setPrompt] = useState(step.prompt);
  const [edit, setEdit] = useState(false);
  const [copied, setCopied] = useState(false);
  const [hint, setHint] = useState(0);
  const [answer, setAnswer] = useState(false);
  return (
    <>
      <small>{`STEP ${current + 1} OF ${total}`}</small>
      <h2>{step.label}</h2>
      <Claude>{step.narration}</Claude>
      <section className="prompt">
        <div className="row">
          <MessageSquareText />
          <strong>Suggested prompt</strong>
          <button title={edit ? "Save prompt" : "Edit prompt"} onClick={() => setEdit(!edit)}>
            {edit ? <Check /> : <Pencil />}
          </button>
          <button
            title="Copy prompt"
            onClick={async () => {
              if (await copyText(prompt)) {
                setCopied(true);
                setTimeout(() => setCopied(false), 1600);
              } else setEdit(true);
            }}
          >
            {copied ? <Check /> : <Copy />}
          </button>
        </div>
        {edit ? (
          <textarea
            autoFocus
            aria-label="Suggested prompt"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
          />
        ) : (
          <p>{prompt}</p>
        )}
        <div className="actions">
          <button className="solid" disabled={!prompt.trim()} onClick={() => ask(prompt)}>
            <Send />
            Ask Claude
          </button>
        </div>
      </section>
      {message}
      <section className="look">
        <strong>
          <Eye />
          What to look for
        </strong>
        <p>{step.lookFor}</p>
        {hint > 0 && <div className="notice">{step.hints[hint - 1]}</div>}
        {answer && <div className="notice">{step.answer}</div>}
        {activity(
          <>
            <button onClick={() => setHint((hint + 1) % (step.hints.length + 1))}>
              <Lightbulb />
              {!hint ? "Hint" : hint < step.hints.length ? "Another hint" : "Hide hint"}
            </button>
            <button onClick={() => setAnswer(!answer)}>
              <BookOpen />
              {answer ? "Hide answer" : "Show answer"}
            </button>
          </>,
        )}
      </section>
      <footer>
        <button disabled={!current} onClick={back}>
          <ArrowLeft />
          Previous
        </button>
        {status !== "Done" && <button onClick={() => advance("Skipped")}>Skip</button>}
        <button className="hollow" onClick={() => advance("Done")}>
          <Check />
          {status === "Done" ? "Continue" : "Mark done"}
        </button>
      </footer>
    </>
  );
}
