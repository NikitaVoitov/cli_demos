import { useState, type ReactNode } from "react";
import { Check, ChevronDown, ExternalLink, SkipForward, Trash2, X } from "lucide-react";
import type { Progress, StepStatus, WorkshopManifest } from "../../../shared/types";
import Cleanup from "./Cleanup";
import Completion from "./Completion";
import StepPanel from "./StepPanel";

/** The list of steps with the current one next to it. Give it a key for the step, so each one starts from a clean slate. */
export default function Guide({
  manifest,
  progress,
  live,
  message,
  activity,
  ask,
  openSplunk,
  jump,
  advance,
  cleanUp,
}: {
  manifest: WorkshopManifest;
  progress: Progress;
  live: boolean;
  message: ReactNode;
  activity: (buttons: ReactNode) => ReactNode;
  ask: (prompt: string) => void;
  openSplunk: () => void;
  jump: (step: number) => void;
  advance: (status: StepStatus) => void;
  cleanUp: (forgetTokens: boolean) => void;
}) {
  const [expand, setExpand] = useState(false);
  const [link, setLink] = useState(false);
  const [cleanup, setCleanup] = useState(false);
  const { steps, completion } = manifest;
  const { steps: status, current } = progress;
  const step = steps[current];
  const { splunk } = step ?? completion;
  // The prototype has no Splunk to open, so it says what would open.
  const open = live ? openSplunk : () => setLink(!link);
  return (
    <div className="layout">
      <aside>
        <div className={"panel outlineList " + (expand ? "open" : "")}>
          <button
            aria-expanded={expand}
            className="row listTitle"
            onClick={() => setExpand(!expand)}
          >
            <strong>Workshop steps</strong>
            <span>{`${status.filter((s) => s === "Done").length} / ${steps.length}`}</span>
            <ChevronDown />
          </button>
          <div className="track">
            {status.map((s, i) => (
              <i key={i} className={s === "Done" ? "passed" : ""} />
            ))}
          </div>
          <div className="links">
            {steps.map(({ chapter, label }, i) => (
              <button
                key={chapter}
                aria-current={current === i ? "step" : undefined}
                onClick={() => {
                  setExpand(false);
                  jump(i);
                }}
              >
                <span className={"number " + status[i]} aria-label={status[i] || `Step ${i + 1}`}>
                  {status[i] === "Done" ? <Check /> : status[i] ? <SkipForward /> : i + 1}
                </span>
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="tools">
          <button className="link" onClick={open}>
            <ExternalLink />
            Open in Splunk
          </button>
          <button onClick={() => setCleanup(true)}>
            <Trash2 />
            Clean up
          </button>
        </div>
        {link && (
          <div className="notice stack">
            <div className="row">
              <strong>Splunk Web · Preview</strong>
              <button aria-label="Close preview" onClick={() => setLink(false)}>
                <X />
              </button>
            </div>
            This would open {splunk.label} in your browser.
            <code>{splunk.path}</code>
          </div>
        )}
      </aside>
      <article className="panel detail" tabIndex={-1}>
        {cleanup ? (
          <Cleanup
            live={live}
            creates={[...new Set(manifest.writes.map((w) => w.kind))].join(", ")}
            cancel={() => setCleanup(false)}
            confirm={cleanUp}
          />
        ) : step ? (
          <StepPanel
            step={step}
            current={current}
            total={steps.length}
            status={status[current]}
            message={message}
            activity={activity}
            ask={ask}
            back={() => jump(current - 1)}
            advance={advance}
          />
        ) : (
          <>
            <Completion manifest={manifest} status={status} openSplunk={open} jump={jump} />
            {message}
          </>
        )}
      </article>
    </div>
  );
}
