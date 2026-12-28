import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./wizard/App";
import { connectRunner, type Runner } from "./runner";
import "./index.css";

async function runner(): Promise<Runner> {
  if (!import.meta.env.DEV) return connectRunner();
  const [{ mockRunner }, { prototypeManifest }] = await Promise.all([
    import("./prototype/mock"),
    import("./prototype/manifest"),
  ]);
  return mockRunner(await prototypeManifest());
}

const root = createRoot(document.getElementById("root")!);
runner()
  .then(async (r) => {
    const data = await r.load();
    root.render(
      <StrictMode>
        <App runner={r} initial={data} />
      </StrictMode>,
    );
  })
  .catch((error: Error) => {
    root.render(
      <div data-theme={matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"}>
        <article className="panel stack">
          <h2>The workshop can’t be opened</h2>
          <p>{error.message}</p>
        </article>
      </div>,
    );
  });
