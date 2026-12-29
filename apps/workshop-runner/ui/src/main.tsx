import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import Root, { Plain } from "./Root";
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
        <Root runner={r} initial={data} />
      </StrictMode>,
    );
  })
  .catch((error: Error) => {
    root.render(
      <Plain dark={matchMedia("(prefers-color-scheme: dark)").matches} title="The workshop can’t be opened">
        <p>{error.message}</p>
      </Plain>,
    );
  });
