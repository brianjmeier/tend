import { defineConfig } from "vite";
import { pageOutsideTheDaemon } from "../vite.shared";

const root = new URL("./", import.meta.url).pathname;
const repository = new URL("../../../", import.meta.url).pathname;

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
