import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Clock3,
  Copy,
  Download,
  ExternalLink,
  Eye,
  Layers,
  Lightbulb,
  ListChecks,
  Maximize2,
  Minimize2,
  Moon,
  Pencil,
  Play,
  Send,
  SkipForward,
  Sun,
  Trash2,
  X,
  MessageSquareText,
  BookOpen,
} from "lucide-react";
import { buildChecklist, isOk } from "../../../shared/kinds";
import type { Connection, Progress, StepStatus, ViewData } from "../../../shared/types";
import type { Runner } from "../runner";
import Story, { Claude, Learning } from "./Story";
import Ready from "./Ready";
import Activity from "./Activity";
import { copyText } from "../copy";

function Wave() {
  return (
    <svg className="wave" aria-hidden viewBox="0 0 460 145" preserveAspectRatio="none">
      <defs>
        <linearGradient id="wave">
          <stop stopColor="var(--accent)" />
          <stop offset=".52" stopColor="var(--action-primary)" />
          <stop offset="1" stopColor="var(--warm)" />
        </linearGradient>
      </defs>
      {Array.from({ length: 33 }, (_, i) => (
        <path
          key={i}
          d={`M0 ${95 + i} C100 ${100 - i * 2},118 ${135 - i * 3},190 ${74 + i * 1.5} S285 ${-30 + i * 5},350 ${41 + i * 1.9} S420 ${130 - i * 3},470 ${65 - i}`}
          stroke="url(#wave)"
          fill="none"
          strokeWidth="1.1"
          opacity=".64"
        />
      ))}
    </svg>
  );
}
type Host = { dark: boolean; fullscreen: boolean };

/** Reads the workshop's progress while the view is visible: often during a job, now and then otherwise. */
function useProgress(runner: Runner, initial: ViewData) {
  const [data, setData] = useState(initial);
  // Counts the visitor's own changes, so an answer that was on its way when they clicked is ignored.
  const changes = useRef(0);
  const progress = data.progress;

  useEffect(() => {
    let stopped = false;
    let timer = 0;
    const tick = async () => {
      const seen = changes.current;
      try {
        if (!document.hidden) {
          const next = await runner.progress();
          if (!stopped && seen === changes.current) {
            // New dates or object names change the text, so the manifest is read again.
            if (next.revision !== data.progress.revision) setData(await runner.load());
            else
              setData((d) =>
                JSON.stringify(d.progress) === JSON.stringify(next) ? d : { ...d, progress: next },
              );
          }
        }
      } catch {
        // The runner is restarting; the next tick tries again.
      }
      if (!stopped) timer = window.setTimeout(tick, wait);
    };
    const wait = progress.job ? (runner.live ? 1000 : 60) : 4000;
    timer = window.setTimeout(tick, wait);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [runner, data.progress.revision, progress.job]);

  const change = (update: Partial<Progress>, connection?: Connection) => {
    changes.current++;
    setData((d) => ({
      ...d,
      progress: { ...d.progress, ...update },
      connection: connection ?? d.connection,
    }));
  };
  return { ...data, change };
}

export default function App({ runner, initial }: { runner: Runner; initial: ViewData }) {
  const { manifest, progress, connection, runner: version, change } = useProgress(runner, initial);
  const { steps, completion } = manifest;
  const { steps: status, current, begun } = progress;

  const [dirty, setDirty] = useState(false);
  const [resets, setResets] = useState(0);
  const checklist = buildChecklist(manifest, connection.deployment).flatMap((g) => g.rows);
  const ready = !dirty && checklist.every((r) => isOk(progress.rows[r.id]?.light));
  const failures = dirty ? [] : checklist.filter((r) => progress.rows[r.id]?.light === "failed");
  // Once every check has passed, the workshop stays open: a later failure is shown, not enforced.
  const unlocked = !dirty && progress.unlocked;
  const started = status.some(Boolean);

  const [overview, setOverview] = useState(!begun);
  const setBegun = (value: boolean) => {
    if (value === begun) return;
    change({ begun: value });
    void runner.saveSteps({ begun: value }).catch(() => {});
  };
  function beginSetup() {
    setBegun(true);
    setOverview(false);
  }
  function beginGuide() {
    beginSetup();
    setRun(true);
    requestAnimationFrame(() => document.querySelector<HTMLElement>(".detail")?.focus());
  }
  const [host, setHost] = useState<Host>(runner.host);
  const [dark, setDark] = useState(runner.host.dark);
  useEffect(
    () =>
      runner.onHost((next) => {
        setHost(next);
        setDark(next.dark);
      }),
    [runner],
  );
  const compact = !host.fullscreen;
  const setCompact = (value: boolean) => void runner.fullscreen(!value).catch(() => {});
  const [card, setCard] = useState(runner.view === "card");
  const [run, setRun] = useState(
    unlocked && (runner.view !== "wizard" || (runner.live && started)),
  );
  const [expand, setExpand] = useState(false),
    [hint, setHint] = useState(0),
    [answer, setAnswer] = useState(false),
    [edit, setEdit] = useState(false),
    [copied, setCopied] = useState(false);
  const [link, setLink] = useState(false);
  const [chat, setChat] = useState(""),
    [sent, setSent] = useState(false),
    [notice, setNotice] = useState(""),
    [cleanup, setCleanup] = useState(false),
    [forget, setForget] = useState(true);
  const step = steps[current],
    done = status.filter((s) => s === "Done").length,
    complete = done === steps.length;
  const [prompt, setPrompt] = useState(step?.prompt ?? "");
  const writeKinds = [...new Set(manifest.writes.map((w) => w.kind))].join(", ");
  const splunk = (step ?? completion).splunk;

  // The step can change here or in the chat; both start the new step from a clean slate.
  useEffect(() => {
    setLink(false);
    setPrompt(step?.prompt ?? "");
    setAnswer(false);
    setHint(0);
    setExpand(false);
    setEdit(false);
    setChat("");
    setCopied(false);
    setCleanup(false);
    setNotice("");
  }, [current, step?.prompt]);

  useEffect(() => {
    if (!begun) setOverview(true);
    if (!unlocked) setRun(false);
  }, [begun, unlocked]);

  const summary = !unlocked
    ? `The workshop wizard shows Get ready: ${checklist.filter((r) => isOk(progress.rows[r.id]?.light)).length} of ${checklist.length} checks passed${progress.job ? `, ${progress.job} is running` : ""}.`
    : step
      ? `The workshop wizard shows step ${current + 1} of ${steps.length}, "${step.label}". workshop_get_data_reference has the data this step uses.`
      : "Every step of the workshop is finished.";
  useEffect(() => runner.tell(summary), [runner, summary]);

  function place(next: StepStatus[], i: number) {
    change({ steps: next, current: i });
    attempt(runner.saveSteps({ steps: next, current: i }));
  }
  function jump(i: number, next = status) {
    setOverview(false);
    setExpand(false);
    place(next, i);
    requestAnimationFrame(() => document.querySelector<HTMLElement>(".detail")?.focus());
  }
  function advance(value: StepStatus) {
    const next = status.map((s, i) => (i === current ? value : s));
    const pending = next.indexOf("");
    if (pending === -1) {
      jump(status[current] === "Done" ? current + 1 : steps.length, next);
    } else {
      jump(current === steps.length - 1 ? pending : current + 1, next);
    }
  }
  const attempt = (action: Promise<unknown>) => {
    setNotice("");
    action.catch((error: Error) => setNotice(error.message));
  };
  function ask(text: string) {
    if (runner.live) return attempt(runner.send(text));
    setChat(text);
    setSent(false);
  }
  function openSplunk() {
    if (runner.live)
      return attempt(
        runner.open(`${(connection.values.webUrl ?? "").replace(/\/+$/, "")}${splunk.path}`),
      );
    setLink(!link);
  }
  const here = <T extends { step: number }>(all: T[]) => all.filter((x) => x.step === current);
  const activity = (buttons?: ReactNode) => (
    <Activity
      key={current}
      searches={here(progress.searches)}
      skills={here(progress.skills)}
      actions={here(progress.actions)}
      web={connection.values.webUrl ?? ""}
      open={(url) => attempt(runner.open(url))}
    >
      {buttons}
    </Activity>
  );
  const message = notice ? (
    <div className="notice stack">
      <div className="row">
        <span>{notice}</span>
        <button aria-label="Close message" onClick={() => setNotice("")}>
          <X />
        </button>
      </div>
    </div>
  ) : (
    chat && (
      <div className="notice stack">
        <div className="row">
          <strong>Claude chat · Preview</strong>
          <button aria-label="Close chat" onClick={() => setChat("")}>
            <X />
          </button>
        </div>
        {sent ? (
          <>
            <p>{chat}</p>
            <strong>Claude</strong>
            <p>{step?.answer}</p>
            {!card && (
              <button
                className="hollow"
                onClick={() => {
                  setCard(true);
                  setChat("");
                  setCompact(true);
                }}
              >
                <Minimize2 />
                View step card
              </button>
            )}
          </>
        ) : (
          <>
            <textarea
              aria-label="Chat draft"
              value={chat}
              onChange={(e) => setChat(e.target.value)}
            />
            <button className="solid" disabled={!chat.trim()} onClick={() => setSent(true)}>
              Send to Claude <Send />
            </button>
          </>
        )}
      </div>
    )
  );
  const send = (
    <button className="solid" disabled={!prompt.trim()} onClick={() => ask(prompt)}>
      <Send />
      Ask Claude
    </button>
  );
  return (
    <div
      data-theme={dark ? "dark" : "light"}
      className={
        runner.live || !compact
          ? ""
          : location.search.includes("width=320")
            ? "tiny compact"
            : "compact"
      }
    >
      {version.outdated ? (
        <article className="panel stack">
          <small>UPDATE NEEDED</small>
          <h2>Update the Workshop Runner</h2>
          <p>
            {`“${manifest.title}” needs runner ${version.required} or later. You have ${version.version}.`}
          </p>
          <p>Install the new file over the current one. Your workshop progress is kept.</p>
          <div className="actions">
            <button className="solid" onClick={() => attempt(runner.open(version.download))}>
              <Download />
              Download the update
            </button>
          </div>
          {message}
        </article>
      ) : card && step ? (
        <article className="panel stack">
          <small>
            STEP {current + 1}
            {` OF ${steps.length}`}
          </small>
          <h2>{step.label}</h2>
          <Claude>{step.narration}</Claude>
          <strong>What to look for</strong>
          <p>{step.lookFor}</p>
          {activity()}
          {steps[current + 1] && <p>Next: {steps[current + 1].label}</p>}
          <div className="actions">
            {send}
            <button
              className="hollow"
              onClick={() => {
                setCompact(false);
                setCard(false);
              }}
            >
              <Maximize2 />
              Open lab guide
            </button>
          </div>
          {message}
        </article>
      ) : (
        <>
          <header>
            <div className="wrap row">
              <div className="brand">splunk&gt;</div>
              <span className="product">Workshop Runner</span>
              <button title={dark ? "Light mode" : "Dark mode"} onClick={() => setDark(!dark)}>
                {dark ? <Sun /> : <Moon />}
              </button>
              <button
                title={compact ? "Expand workshop" : "Inline view"}
                onClick={() => setCompact(!compact)}
              >
                {compact ? <Maximize2 /> : <Minimize2 />}
              </button>
            </div>
          </header>
          <main className="wrap">
            <section className="hero">
              <Wave />
              <div className="meta">
                <Clock3 />
                {` ${manifest.durationMinutes} min `}
                <Layers />
                {` ${steps.length} steps`}
              </div>
              <h1>{manifest.title}</h1>
            </section>
            <Story
              overview={manifest.overview}
              open={overview}
              toggle={() => setOverview(!overview)}
              begin={
                begun
                  ? undefined
                  : () => {
                      beginSetup();
                      requestAnimationFrame(() =>
                        document.querySelector<HTMLElement>(".readiness")?.focus(),
                      );
                    }
              }
            />
            <nav>
              <button
                aria-pressed={!run}
                onClick={() => {
                  beginSetup();
                  setRun(false);
                  setLink(false);
                  setChat("");
                  setCleanup(false);
                }}
              >
                <ListChecks />
                Get ready {ready && <Check className="success" />}
              </button>
              <button aria-pressed={run} disabled={!unlocked} onClick={beginGuide}>
                <Play />
                Run workshop
              </button>
            </nav>
            <div hidden={run}>
              <Ready
                key={resets}
                runner={runner}
                manifest={manifest}
                progress={progress}
                connection={connection}
                change={change}
                dirty={dirty}
                setDirty={setDirty}
                ready={ready}
                unlocked={unlocked}
                start={beginGuide}
                onBegin={beginSetup}
              />
            </div>
            {run && failures.length > 0 && !progress.job && (
              <div className="notice issues">
                <span>
                  {`The last check found a problem with ${failures.map((f) => f.title).join(", ")}. Some steps may not work until it is fixed.`}
                </span>
                <button className="link" onClick={() => setRun(false)}>
                  View checks
                </button>
              </div>
            )}
            {run && (
              <div className="layout">
                <aside>
                  <div className={"panel outlineList " + (expand ? "open" : "")}>
                    <button
                      aria-expanded={expand}
                      className="row listTitle"
                      onClick={() => setExpand(!expand)}
                    >
                      <strong>Workshop steps</strong>
                      <span>
                        {done}
                        {` / ${steps.length}`}
                      </span>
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
                          onClick={() => jump(i)}
                        >
                          <span
                            className={"number " + status[i]}
                            aria-label={status[i] || `Step ${i + 1}`}
                          >
                            {status[i] === "Done" ? <Check /> : status[i] ? <SkipForward /> : i + 1}
                          </span>
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="tools">
                    <button className="link" onClick={openSplunk}>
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
                    <div className="stack">
                      <h2>Clean up workshop?</h2>
                      <p>
                        {runner.live
                          ? `This deletes the indexes with their data, the HEC token and the ${writeKinds} this workshop created in your Splunk, and resets your progress. Nothing else in Splunk changes.`
                          : `This resets the demo and removes workshop indexes, data, HEC token and ${writeKinds} from the simulation. Your Splunk settings won’t change.`}
                      </p>
                      {runner.live && (
                        <>
                          <label>
                            <input
                              type="checkbox"
                              checked={forget}
                              onChange={() => setForget(!forget)}
                            />
                            Forget my Splunk tokens on this computer
                          </label>
                          <p>
                            Tokens stay valid in Splunk until they expire. Delete the MCP token in
                            the MCP Server app and the REST token under Settings &gt; Tokens.
                          </p>
                        </>
                      )}
                      <div className="actions">
                        <button className="hollow" onClick={() => setCleanup(false)}>
                          Cancel
                        </button>
                        <button
                          className="solid"
                          onClick={() => {
                            setRun(false);
                            setCleanup(false);
                            setResets(resets + 1);
                            attempt(runner.job("cleanup", forget).then((next) => change(next)));
                            window.scrollTo(0, 0);
                          }}
                        >
                          Confirm cleanup
                        </button>
                      </div>
                    </div>
                  ) : !step ? (
                    <div className="stack">
                      <h2>{complete ? completion.title : "End of workshop"}</h2>
                      {complete && (
                        <>
                          <Claude>{completion.message}</Claude>
                          <Learning objectives={manifest.overview.objectives} complete />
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
                        <button
                          className={complete ? "hollow" : "solid"}
                          onClick={() => jump(complete ? 0 : status.indexOf("Skipped"))}
                        >
                          {complete ? "Review steps" : "Revisit skipped steps"}
                        </button>
                      </div>
                      {message}
                    </div>
                  ) : (
                    <>
                      <small>
                        STEP {current + 1}
                        {` OF ${steps.length}`}
                      </small>
                      <h2>{step.label}</h2>
                      <Claude>{step.narration}</Claude>
                      <section className="prompt">
                        <div className="row">
                          <MessageSquareText />
                          <strong>Suggested prompt</strong>
                          <button
                            title={edit ? "Save prompt" : "Edit prompt"}
                            onClick={() => setEdit(!edit)}
                          >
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
                        <div className="actions">{send}</div>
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
                              {!hint
                                ? "Hint"
                                : hint < step.hints.length
                                  ? "Another hint"
                                  : "Hide hint"}
                            </button>
                            <button onClick={() => setAnswer(!answer)}>
                              <BookOpen />
                              {answer ? "Hide answer" : "Show answer"}
                            </button>
                          </>,
                        )}
                      </section>
                      <footer>
                        <button disabled={!current} onClick={() => jump(current - 1)}>
                          <ArrowLeft />
                          Previous
                        </button>
                        {status[current] !== "Done" && (
                          <button onClick={() => advance("Skipped")}>Skip</button>
                        )}
                        <button className="hollow" onClick={() => advance("Done")}>
                          <Check />
                          {status[current] === "Done" ? "Continue" : "Mark done"}
                        </button>
                      </footer>
                    </>
                  )}
                </article>
              </div>
            )}
          </main>
        </>
      )}
    </div>
  );
}
