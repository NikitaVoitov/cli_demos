import { Clock3, Layers, Maximize2, Minimize2, Moon, Sun } from "lucide-react";
import type { WorkshopManifest } from "../../../shared/types";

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

export function Header({
  dark,
  setDark,
  expand,
}: {
  dark: boolean;
  setDark: (dark: boolean) => void;
  /** Left out when the chat has no larger place for the view. */
  expand?: { on: boolean; set: (on: boolean) => void };
}) {
  return (
    <header>
      <div className="wrap row">
        <div className="brand">splunk&gt;</div>
        <span className="product">Workshop Runner</span>
        <button title={dark ? "Light mode" : "Dark mode"} onClick={() => setDark(!dark)}>
          {dark ? <Sun /> : <Moon />}
        </button>
        {expand && (
          <button
            title={expand.on ? "Inline view" : "Expand workshop"}
            onClick={() => expand.set(!expand.on)}
          >
            {expand.on ? <Minimize2 /> : <Maximize2 />}
          </button>
        )}
      </div>
    </header>
  );
}

export function Hero({ manifest }: { manifest: WorkshopManifest }) {
  return (
    <section className="hero">
      <Wave />
      <div className="meta">
        <Clock3 />
        {` ${manifest.durationMinutes} min `}
        <Layers />
        {` ${manifest.steps.length} steps`}
      </div>
      <h1>{manifest.title}</h1>
    </section>
  );
}
