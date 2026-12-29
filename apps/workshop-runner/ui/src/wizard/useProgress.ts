import { useEffect, useRef, useState } from "react";
import type { Connection, Progress, ViewData } from "../../../shared/types";
import type { Runner } from "../runner";

/** Reads the workshop's progress while the view is visible: often during a job, now and then otherwise. */
export function useProgress(runner: Runner, initial: ViewData) {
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
