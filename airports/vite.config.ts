import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { readFile } from "node:fs/promises";
import path from "node:path";

const PUBLIC = path.resolve(__dirname, "../public");

/**
 * Like /tfl, the app takes its tokens and shared components from
 * /london/styles.css. In production that is a sibling path on the same site;
 * the dev server only knows about /airports/, so it is handed the file here.
 */
const sharedStyles: Plugin = {
  name: "shared-styles",
  configureServer(server) {
    server.middlewares.use("/london/styles.css", async (_req, res) => {
      res.setHeader("Content-Type", "text/css");
      res.end(await readFile(path.join(PUBLIC, "london/styles.css")));
    });
  },
};

// The build is committed: Cloudflare Pages serves ../public with no build step.
export default defineConfig({
  base: "/airports/",
  plugins: [react(), sharedStyles],
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  build: {
    outDir: path.join(PUBLIC, "airports"),
    emptyOutDir: true,
    chunkSizeWarningLimit: 1500,
  },
});
