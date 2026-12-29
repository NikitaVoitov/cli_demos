import path from "node:path";
import { pathToFileURL } from "node:url";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { viteSingleFile } from "vite-plugin-singlefile";

const root = import.meta.dirname;

/** The prototype reads the workshop the hub publishes, so there is one copy of its text. */
function prototypeWorkshop(): Plugin {
  return {
    name: "prototype-workshop",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/prototype-workshop.json", async (_req, res) => {
        try {
          // Not a plain import: Vite would follow it for every build, and the hub's own packages aren't needed to pack.
          const plugin = pathToFileURL(path.join(root, "../../hub/plugins/workshops.ts")).href;
          const { buildWorkshops } = await import(plugin);
          const { manifests } = buildWorkshops(path.join(root, "../../../scenarios"), path.join(root, ".."));
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(manifests[0]));
        } catch (error) {
          res.statusCode = 500;
          res.end((error as Error).message);
        }
      });
    },
  };
}

// The runner serves the view as one HTML file with everything inside, so it loads nothing from the network.
export default defineConfig({
  plugins: [prototypeWorkshop(), react(), tailwindcss(), viteSingleFile()],
  server: { port: 5174, fs: { allow: [path.join(root, "..")] } },
  build: { assetsInlineLimit: 100_000_000, target: "es2022" },
});
