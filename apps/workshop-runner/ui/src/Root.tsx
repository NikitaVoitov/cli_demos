import { Component, useEffect, useState, type ReactNode } from "react";
import { RotateCw } from "lucide-react";
import type { ViewData } from "../../shared/types";
import type { Runner } from "./runner";
import App from "./wizard/App";

/** A page with one message, for when there is no wizard to show. */
export function Plain({ dark, title, children }: { dark: boolean; title: string; children: ReactNode }) {
  return (
    <div data-theme={dark ? "dark" : "light"}>
      <article className="panel stack">
        <h2>{title}</h2>
        {children}
      </article>
    </div>
  );
}

/** An error while drawing would leave the view empty. This shows what happened instead. */
class ErrorBoundary extends Component<
  { fallback: (error: Error) => ReactNode; children: ReactNode },
  { error?: Error }
> {
  state: { error?: Error } = {};
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    return this.state.error ? this.props.fallback(this.state.error) : this.props.children;
  }
}

/** The wizard, or why it isn't shown: a newer view has replaced it, or it failed. */
export default function Root({ runner, initial }: { runner: Runner; initial: ViewData }) {
  const [data, setData] = useState(initial);
  const [round, setRound] = useState(0);
  const [superseded, setSuperseded] = useState(false);
  const [problem, setProblem] = useState("");
  useEffect(() => runner.onSuperseded(setSuperseded), [runner]);

  /** Starts the wizard again with the workshop as it is now. */
  async function restart() {
    setProblem("");
    try {
      setData(await runner.load());
      setRound((n) => n + 1);
      return true;
    } catch (error) {
      setProblem((error as Error).message);
      return false;
    }
  }
  const failed = problem && <p className="bad">{problem}</p>;

  if (superseded)
    return (
      <Plain dark={runner.host.dark} title="The workshop continues in a newer view">
        <p>
          {runner.view === "card"
            ? "The current step is further down in the chat."
            : "It is further down in the chat, or in the panel next to it."}
        </p>
        {failed}
        <button
          className="hollow"
          onClick={async () => {
            if (await restart()) runner.takeOver();
          }}
        >
          Continue here instead
        </button>
      </Plain>
    );
  return (
    <ErrorBoundary
      key={round}
      fallback={(error) => (
        <Plain dark={runner.host.dark} title="The wizard stopped working">
          <p>Your workshop is safe: its progress is saved on this computer.</p>
          <code>{error.message}</code>
          {failed}
          <button className="solid" onClick={restart}>
            <RotateCw />
            Try again
          </button>
        </Plain>
      )}
    >
      <App runner={runner} initial={data} />
    </ErrorBoundary>
  );
}
