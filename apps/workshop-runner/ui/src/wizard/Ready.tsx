import { useEffect, useState } from "react";
import {
  Check,
  ChevronDown,
  Circle,
  CircleAlert,
  CircleCheck,
  Cloud,
  Server,
  LockKeyhole,
  LoaderCircle,
  ArrowRight,
  RefreshCw,
} from "lucide-react";
import {
  DEPLOYMENTS,
  buildChecklist,
  connectionFields,
  isOk,
  setupSummary,
  type FieldDef,
} from "../../../shared/kinds";
import type { Connection, Progress, WorkshopManifest } from "../../../shared/types";
import type { JobKind, Runner } from "../runner";
import { SAMPLE_VALUES, sampleValues } from "../prototype/mock";

const CLOSED = -2;
const FORM = -1;

export default function Ready({
  runner,
  manifest,
  progress,
  connection,
  change,
  dirty,
  setDirty,
  onBegin,
  ready,
  unlocked,
  start,
}: {
  runner: Runner;
  manifest: WorkshopManifest;
  progress: Progress;
  connection: Connection;
  change: (update: Partial<Progress>, connection?: Connection) => void;
  /** The form differs from the connection that was checked. */
  dirty: boolean;
  setDirty: (dirty: boolean) => void;
  onBegin: () => void;
  /** No check failed. */
  ready: boolean;
  /** The workshop is open, even if a later check failed. */
  unlocked: boolean;
  start: () => void;
}) {
  const [deployment, setDeployment] = useState(connection.deployment),
    [values, setValues] = useState(connection.values);
  const [help, setHelp] = useState(""),
    [problem, setProblem] = useState(""),
    [starting, setStarting] = useState<JobKind | "">(""),
    [invalid, setInvalid] = useState(false);

  const fields = connectionFields(manifest, deployment);
  const groups = buildChecklist(manifest, deployment);
  // The first rows show as running from the click on, before the runner has answered.
  const first =
    starting && !progress.job
      ? starting === "check"
        ? groups[0].rows
        : groups[2].rows.slice(0, 1)
      : [];
  const light = (id: string) =>
    first.some((r) => r.id === id)
      ? "running"
      : dirty
        ? "pending"
        : (progress.rows[id]?.light ?? "pending");
  const count = (rows: { id: string }[], what: string) =>
    rows.filter((r) => light(r.id) === what).length;
  // Something optional that isn't installed is nothing to do.
  const all = groups.flatMap((g) => g.rows).filter((r) => light(r.id) !== "skipped");
  const total = all.length,
    passed = count(all, "passed"),
    failures = count(all, "failed");
  const busy = !!starting || !!progress.job;
  const running = all.filter((r) => light(r.id) === "running");
  const settled = (i: number) => groups[i].rows.every((r) => isOk(light(r.id)));
  const connected = !dirty && settled(0);
  /** The checks passed and only the setup group is left. */
  const canSetUp = connected && settled(1) && !settled(2);

  // Follows the work: the group that is running, then the one that failed or comes next.
  const active = groups.findIndex((g) => count(g.rows, "running") > 0);
  const broken = groups.findIndex((g) => count(g.rows, "failed") > 0);
  const focus = busy
    ? active === -1
      ? undefined
      : active
    : broken !== -1
      ? broken
      : ready
        ? CLOSED
        : canSetUp
          ? 2
          : FORM;
  const [open, setOpen] = useState(focus ?? CLOSED);
  useEffect(() => {
    if (focus !== undefined) setOpen(ready ? CLOSED : focus);
  }, [focus, ready]);

  const checked = all
    .map((r) => progress.rows[r.id]?.checkedAt ?? "")
    .reduce((a, b) => (b > a ? b : a), "");

  function reset() {
    onBegin();
    setDirty(true);
    setHelp("");
    setProblem("");
    setOpen(FORM);
    setInvalid(false);
  }
  const isSaved = (field: FieldDef) =>
    connection.saved.includes(field.key) && deployment === connection.deployment;
  function valid(field: FieldDef) {
    const v = (values[field.key] ?? "").trim();
    if (field.type === "checkbox") return true;
    if (field.type === "secret" && isSaved(field)) return true;
    return field.type === "url" ? /^https:\/\/[^\s/]+/.test(v) : !!v;
  }
  async function job(kind: JobKind) {
    setStarting(kind);
    setHelp("");
    setProblem("");
    try {
      change(await runner.job(kind));
    } catch (error) {
      setProblem((error as Error).message);
    }
    setStarting("");
  }
  async function check() {
    onBegin();
    if (!fields.every(valid)) {
      setInvalid(true);
      setOpen(FORM);
      return;
    }
    setStarting("check");
    try {
      await runner.saveConnection({ deployment, values });
    } catch (error) {
      setStarting("");
      setProblem((error as Error).message);
      return;
    }
    // Tokens leave the page as soon as the runner has them.
    const secrets = fields.filter((f) => f.type === "secret").map((f) => f.key);
    const kept = runner.live
      ? Object.fromEntries(Object.entries(values).filter(([key]) => !secrets.includes(key)))
      : values;
    setValues(kept);
    change(
      {},
      {
        deployment,
        values: kept,
        saved: runner.live ? [...new Set([...connection.saved, ...secrets])] : [],
      },
    );
    setDirty(false);
    await job("check");
  }
  async function forgetTokens() {
    try {
      change(await runner.forgetTokens(), { ...connection, saved: [] });
      setOpen(FORM);
    } catch (error) {
      setProblem((error as Error).message);
    }
  }
  /** The next thing to do, on the main button. A failed setup continues where it stopped. */
  const next = () => (canSetUp ? job("setup") : check());
  return (
    <section className="panel readiness" tabIndex={-1}>
      <div className="row">
        <h2>
          {ready
            ? "Ready to run"
            : failures > 1
              ? `${failures} issues to resolve`
              : failures
                ? "One issue to resolve"
                : "Get ready"}
        </h2>
        <span aria-live="polite">
          {passed} of {total} passed
        </span>
      </div>
      <div className="meter">
        <div style={{ width: `${(100 * passed) / total}%` }} />
      </div>
      {unlocked && checked && !busy && <p className="checked">{`Last checked ${when(checked)}`}</p>}
      {busy && (
        <Working
          what={
            progress.job === "cleanup"
              ? "Deleting what the workshop created"
              : running.length
                ? running[0].doing === "Checking"
                  ? `Checking ${running.map((r) => r.title).join(", ")}`
                  : // "Create 4 indexes" becomes "Creating 4 indexes".
                    running[0].title.replace(/^\S+/, running[0].doing)
                : "Getting started"
          }
        />
      )}
      <div>
        <button
          className="row groupTitle"
          aria-expanded={open === FORM}
          onClick={() => setOpen(open === FORM ? CLOSED : FORM)}
        >
          {connected ? <CircleCheck className="good" /> : <Circle />}
          <strong>Connection details</strong>
          <span>{DEPLOYMENTS[deployment]}</span>
          <ChevronDown />
        </button>
        {open === FORM && (
          <fieldset className="stack form" disabled={busy}>
            <div className="actions deployments">
              {manifest.environments.map((d) => (
                <label key={d}>
                  <input
                    type="radio"
                    checked={deployment === d}
                    onChange={() => {
                      reset();
                      setDeployment(d);
                      setValues({});
                    }}
                  />
                  {d === "enterprise" ? <Server /> : <Cloud />}
                  {DEPLOYMENTS[d]}
                </label>
              ))}
              {!runner.live && (
                <button
                  className="link"
                  onClick={() => {
                    reset();
                    setValues(sampleValues(deployment));
                  }}
                >
                  Fill sample details
                </button>
              )}
            </div>
            <div className="fields">
              {fields.map((field) =>
                field.type === "checkbox" ? (
                  <label key={field.key}>
                    <input
                      type="checkbox"
                      checked={values[field.key] === "true"}
                      onChange={() => {
                        reset();
                        setValues({
                          ...values,
                          [field.key]: String(values[field.key] !== "true"),
                        });
                      }}
                    />
                    {field.label}
                  </label>
                ) : (
                  <label key={field.key}>
                    {field.label}
                    <input
                      type={field.type === "secret" ? "password" : "text"}
                      autoComplete="off"
                      placeholder={
                        field.type === "secret" && isSaved(field)
                          ? "Saved in your keychain"
                          : runner.live && field.type === "secret"
                            ? ""
                            : SAMPLE_VALUES[field.key]
                      }
                      value={values[field.key] ?? ""}
                      aria-invalid={invalid && !valid(field)}
                      onChange={(e) => {
                        reset();
                        setValues({ ...values, [field.key]: e.target.value });
                      }}
                      onPaste={(e) => {
                        if (!field.pasteTokenInto) return;
                        try {
                          const raw = e.clipboardData.getData("text");
                          const config = JSON.parse(raw);
                          const server = config.mcpServers
                            ? Object.values<any>(config.mcpServers)[0]
                            : config;
                          const token =
                            server.token || server.headers?.Authorization?.replace(/^Bearer /i, "");
                          if (server.url && token) {
                            e.preventDefault();
                            reset();
                            setValues({
                              ...values,
                              [field.key]: String(server.url),
                              [field.pasteTokenInto]: String(token),
                            });
                          }
                        } catch {}
                      }}
                    />
                    {invalid && !valid(field) && (
                      <span className="bad">
                        {field.type === "url" ? "Enter an HTTPS URL" : "Required"}
                      </span>
                    )}
                    {field.hint && <span>{field.hint}</span>}
                  </label>
                ),
              )}
            </div>
            <p>
              <LockKeyhole />
              {runner.live
                ? "Tokens are stored in your system keychain and never sent to the chat. Use tokens that expire in a few days."
                : "Prototype only. Use sample tokens, not real credentials."}
            </p>
            {runner.live && connection.saved.length > 0 && (
              <button className="link" onClick={forgetTokens}>
                Forget saved tokens
              </button>
            )}
          </fieldset>
        )}
        {groups.map(({ title: group }, i) => {
          const rows = groups[i].rows,
            complete = settled(i) && !dirty,
            wrong = count(rows, "failed"),
            warnings = count(rows, "warning"),
            active = count(rows, "running") > 0;
          return (
            <div key={group}>
              <button
                className="row groupTitle"
                aria-expanded={open === i}
                onClick={() => setOpen(open === i ? -2 : i)}
              >
                {active ? (
                  <LoaderCircle className="spin" />
                ) : complete && warnings ? (
                  <CircleAlert className="warn" />
                ) : complete ? (
                  <CircleCheck className="good" />
                ) : wrong ? (
                  <CircleAlert className="bad" />
                ) : (
                  <Circle />
                )}
                <strong>{group}</strong>
                <span>
                  {active
                    ? i === 2 && progress.job !== "check"
                      ? "Setting up"
                      : "Checking"
                    : wrong
                      ? `${wrong} failed`
                      : warnings
                        ? `${warnings} ${warnings === 1 ? "warning" : "warnings"}`
                        : complete
                          ? `${count(rows, "passed")} passed`
                          : "Pending"}
                </span>
                <ChevronDown />
              </button>
              {open === i && (
                <div className="checks">
                  {rows.map(({ id, title, guide, doing, optional }) => {
                    const state = light(id),
                      { detail, action } = progress.rows[id] ?? {};
                    return (
                      <div key={id}>
                        <div className="row">
                          {title}
                          <span
                            className={
                              state === "failed"
                                ? "bad"
                                : state === "passed"
                                  ? "good"
                                  : state === "warning"
                                    ? "warn"
                                    : ""
                            }
                          >
                            {state === "running" ? (
                              <>
                                <LoaderCircle className="spin" />
                                {doing}
                              </>
                            ) : state === "failed" ? (
                              "Failed"
                            ) : state === "warning" ? (
                              "Warning"
                            ) : state === "skipped" ? (
                              "Not installed"
                            ) : state === "passed" ? (
                              <>
                                <Check />
                                Passed
                              </>
                            ) : (
                              "Pending"
                            )}
                          </span>
                        </div>
                        {["running", "warning", "skipped"].includes(state) && detail && (
                          <p>{detail}</p>
                        )}
                        {optional && (state === "warning" || state === "skipped") && (
                          <div className="actions">
                            <button onClick={() => attempt(runner.open(optional.install))}>
                              How to install it
                            </button>
                          </div>
                        )}
                        {state === "failed" && !busy && (
                          <div className="stack">
                            <p className="bad">
                              {detail ?? guide?.failure ?? `${title} check failed.`}
                            </p>
                            <div className="actions">
                              {action === "fresh-names" && (
                                <button onClick={() => job("fresh-names")}>
                                  Load a separate copy
                                </button>
                              )}
                              <button
                                onClick={() =>
                                  runner.live && !guide?.fix?.[deployment]
                                    ? askClaude(title)
                                    : setHelp(help === id ? "" : id)
                                }
                              >
                                How do I fix this?
                              </button>
                              <button onClick={next}>Check again</button>
                            </div>
                            {help === id && (
                              <div className="notice">
                                {runner.live ? (
                                  <div className="stack">
                                    <span>{guide?.fix?.[deployment]}</span>
                                    <div className="actions">
                                      <button onClick={() => askClaude(title)}>Ask Claude</button>
                                      {guide?.docs && (
                                        <button onClick={() => attempt(runner.open(guide.docs!))}>
                                          Read the docs
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                ) : (
                                  <>Claude · Preview — {guide?.fix?.[deployment]}</>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
        {canSetUp && !failures && <p className="notice">{setupSummary(manifest)}</p>}
        {(problem || progress.error) && !busy && (
          <p className="notice bad">{problem || progress.error}</p>
        )}
        <footer>
          {connected && !failures && (
            <button disabled={busy} onClick={check}>
              <RefreshCw />
              Recheck all
            </button>
          )}
          {unlocked && !ready && !busy && (
            <button className="hollow" onClick={start}>
              Run workshop
            </button>
          )}
          <button className="solid" disabled={busy} onClick={ready ? start : next}>
            {busy
              ? (progress.job ?? starting) === "setup" || starting === "fresh-names"
                ? "Setting up…"
                : progress.job === "cleanup"
                  ? "Cleaning up…"
                  : "Checking…"
              : ready
                ? "Run workshop"
                : failures
                  ? "Check again"
                  : canSetUp
                    ? "Set up workshop"
                    : "Check connections"}
            {busy ? <LoaderCircle className="spin" /> : <ArrowRight />}
          </button>
        </footer>
      </div>
    </section>
  );
  function attempt(action: Promise<void>) {
    action.catch((error: Error) => setProblem(error.message));
  }
  function askClaude(title: string) {
    attempt(runner.send(`Help me with: ${title} on ${DEPLOYMENTS[deployment]}.`));
  }
}

function when(iso: string) {
  const date = new Date(iso);
  const time = date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const today = date.toDateString() === new Date().toDateString();
  return today
    ? `today at ${time}`
    : `${date.toLocaleDateString([], { month: "short", day: "numeric" })} at ${time}`;
}

/** What is happening now, with the seconds counting, so a slow Splunk doesn't look like a stuck wizard. */
function Working({ what }: { what: string }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const timer = setInterval(() => setSeconds(Math.round((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <p className="working">
      <LoaderCircle className="spin" aria-hidden />
      <span role="status">{`${what}…`}</span>
      <span aria-hidden>
        {seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`}
      </span>
    </p>
  );
}
