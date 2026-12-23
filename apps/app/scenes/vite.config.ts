import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { pageOutsideTheDaemon } from "../vite.shared";

const root = fileURLToPath(new URL("./", import.meta.url));
const repository = fileURLToPath(new URL("../../../", import.meta.url));

export default defineConfig({
  ...pageOutsideTheDaemon("vite-scenes"),
  root,
  base: "./",
  build: {
    outDir: `${repository}apps/site/scenes`,
    emptyOutDir: true,
    rolldownOptions: {
      input: { index: `${root}index.html`, garden: `${root}garden-page.tsx` },
      output: {
        entryFileNames: (chunk) =>
          chunk.name === "garden" ? "garden.js" : "assets/[name]-[hash].js",
      },
    },
  },
});
