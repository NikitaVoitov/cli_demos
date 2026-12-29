import { useEffect, useState, type ReactNode } from "react";
import { Check, Download, ListChecks, Play } from "lucide-react";
import { buildChecklist, isOk } from "../../../shared/kinds";
import type { StepStatus, ViewData } from "../../../shared/types";
import type { Runner } from "../runner";
import Activity from "./Activity";
import Completion from "./Completion";
import Guide from "./Guide";
import { Header, Hero } from "./Header";
import { ChatPreview, Notice } from "./Message";
import Ready from "./Ready";
import StepCard from "./StepCard";
import Story from "./Story";
import { useProgress } from "./useProgress";

/** Moves the keyboard to a part of the page, after React has drawn it. */
const focus = (part: string) =>
  requestAnimationFrame(() => document.querySelector<HTMLElement>(part)?.focus());

export default function App({ runner, initial }: { runner: Runner; initial: ViewData }) {
  const { manifest, progress, connection, runner: version, change } = useProgress(runner, initial);
  const { steps, completion } = manifest;
  const { steps: status, current, begun } = progress;
  const step = steps[current];

  const [dirty, setDirty] = useState(false);
  const [resets, setResets] = useState(0);
  const checklist = buildChecklist(manifest, connection.deployment).flatMap((g) => g.rows);
  const ready = !dirty && checklist.every((r) => isOk(progress.rows[r.id]?.light));
  const failures = dirty ? [] : checklist.filter((r) => progress.rows[r.id]?.light === "failed");
  // Once every check has passed, the workshop stays open: a later failure is shown, not enforced.
  const unlocked = !dirty && progress.unlocked;

  const [host, setHost] = useState(runner.host);
  const [dark, setDark] = useState(host.dark);
  useEffect(
    () =>
      runner.onHost((next) => {
        setHost(next);
        setDark(next.dark);
      }),
    [runner],
  );
  const expand = (on: boolean) => void runner.fullscreen(on).catch(() => {});

  const [card, setCard] = useState(runner.view === "card");
  const [run, setRun] = useState(
    unlocked && (runner.view !== "wizard" || (runner.live && status.some(Boolean))),
  );
  if (run && !unlocked) setRun(false);

  const [overview, setOverview] = useState(!begun);
  const [wasBegun, setWasBegun] = useState(begun);
  if (begun !== wasBegun) {
    // Cleaning up starts the workshop over.
    setWasBegun(begun);
    if (!begun) setOverview(true);
  }

  const [notice, setNotice] = useState("");
  const [chat, setChat] = useState("");
  // The step can change here or in the chat, and its text with new dates; both start from a clean slate.
  const stepKey = `${current}:${step?.prompt ?? ""}`;
  const [shownStep, setShownStep] = useState(stepKey);
  if (stepKey !== shownStep) {
    setShownStep(stepKey);
    setNotice("");
    setChat("");
  }

  const passed = checklist.filter((r) => isOk(progress.rows[r.id]?.light)).length;
  const summary = !unlocked
    ? `The workshop wizard shows Get ready: ${passed} of ${checklist.length} checks passed${progress.job ? `, ${progress.job} is running` : ""}.`
    : step
      ? `The workshop wizard shows step ${current + 1} of ${steps.length}, "${step.label}". workshop_get_data_reference has the data this step uses.`
      : "Every step of the workshop is finished.";
  useEffect(() => runner.tell(summary), [runner, summary]);

  function attempt(action: Promise<unknown>) {
    setNotice("");
    action.catch((error: Error) => setNotice(error.message));
  }
  function beginSetup() {
    if (!begun) {
      change({ begun: true });
      void runner.saveSteps({ begun: true }).catch(() => {});
    }
    setOverview(false);
  }
  function beginGuide() {
    beginSetup();
    setRun(true);
    focus(".detail");
  }
  function jump(i: number, next = status) {
    setOverview(false);
    change({ steps: next, current: i });
    attempt(runner.saveSteps({ steps: next, current: i }));
    focus(".detail");
  }
  function advance(value: StepStatus) {
    const next = status.map((s, i) => (i === current ? value : s));
    const pending = next.indexOf("");
    if (pending === -1) jump(status[current] === "Done" ? current + 1 : steps.length, next);
    else jump(current === steps.length - 1 ? pending : current + 1, next);
  }
  function cleanUp(forgetTokens: boolean) {
    setRun(false);
    setResets(resets + 1);
    attempt(runner.job("cleanup", forgetTokens).then((next) => change(next)));
    window.scrollTo(0, 0);
  }
  const ask = (text: string) => (runner.live ? attempt(runner.send(text)) : setChat(text));
  const web = connection.values.webUrl ?? "";
  const open = (url: string) => attempt(runner.open(url));
  const openSplunk = () => open(web.replace(/\/+$/, "") + (step ?? completion).splunk.path);

  const message = notice ? (
    <Notice text={notice} close={() => setNotice("")} />
  ) : (
    chat && (
      <ChatPreview
        key={chat}
        draft={chat}
        answer={step?.answer}
        close={() => setChat("")}
        viewCard={
          card
            ? undefined
            : () => {
                setCard(true);
                setChat("");
                expand(false);
              }
        }
      />
    )
  );
  const activity = (buttons?: ReactNode) => (
    <Activity progress={progress} web={web} open={open}>
      {buttons}
    </Activity>
  );

  function content() {
    if (version.outdated)
      return (
        <article className="panel stack">
          <small>UPDATE NEEDED</small>
          <h2>Update the Workshop Runner</h2>
          <p>
            {`“${manifest.title}” needs runner ${version.required} or later. You have ${version.version}.`}
          </p>
          <p>Install the new file over the current one. Your workshop progress is kept.</p>
          <div className="actions">
            <button className="solid" onClick={() => open(version.download)}>
              <Download />
              Download the update
            </button>
          </div>
          {message}
        </article>
      );
    if (card && step)
      return (
        <StepCard
          key={stepKey}
          steps={steps}
          current={current}
          activity={activity()}
          message={message}
          worked={[progress.searches, progress.skills, progress.actions].some((all) =>
            all.some((x) => x.step === current),
          )}
          status={status[current]}
          advance={advance}
          ask={ask}
          openGuide={() => {
            // The card stays in the chat, so Claude opens the guide.
            if (runner.live) return ask("Open the workshop guide.");
            setCard(false);
            expand(true);
          }}
        />
      );
    if (card)
      return (
        <article className="panel">
          <Completion manifest={manifest} status={status} openSplunk={openSplunk} />
          {message}
        </article>
      );
    return (
      <>
        <Header
          dark={dark}
          setDark={setDark}
          expand={host.canExpand ? { on: host.fullscreen, set: expand } : undefined}
        />
        <main className="wrap">
          <Hero manifest={manifest} />
          <Story
            overview={manifest.overview}
            open={overview}
            toggle={() => setOverview(!overview)}
            begin={
              begun
                ? undefined
                : () => {
                    beginSetup();
                    focus(".readiness");
                  }
            }
          />
          <nav>
            <button
              aria-pressed={!run}
              onClick={() => {
                beginSetup();
                setRun(false);
                setChat("");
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
            {!run && message}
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
            <Guide
              key={stepKey}
              manifest={manifest}
              progress={progress}
              live={runner.live}
              message={message}
              activity={activity}
              ask={ask}
              openSplunk={openSplunk}
              jump={jump}
              advance={advance}
              cleanUp={cleanUp}
            />
          )}
        </main>
      </>
    );
  }

  const narrow = location.search.includes("width=320") ? "tiny compact" : "compact";
  return (
    <div
      data-theme={dark ? "dark" : "light"}
      className={runner.live || host.fullscreen ? "" : narrow}
    >
      {content()}
    </div>
  );
}
