
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

import { codeSplitting } from "../build/vite-chunks"

export const HARNESS_OUT = new URL("../../.cache/mermaid-harness/", import.meta.url).pathname

export default defineConfig({
  root: new URL("./", import.meta.url).pathname,
  publicDir: new URL("../../packages/renderer/public", import.meta.url).pathname,
  base: "./",
  logLevel: "warn",
  build: {
    outDir: HARNESS_OUT,
    emptyOutDir: true,
    rolldownOptions: {
      input: new URL("./mermaid-types.html", import.meta.url).pathname,
      output: { codeSplitting },
    },
  },
  plugins: [tailwindcss(), react()],
  resolve: {
    alias: {
      "tend/kit": new URL("../../packages/kit/src/index.ts", import.meta.url).pathname,
      "@ui": new URL("../../examples/ui", import.meta.url).pathname,
    },
  },
})
