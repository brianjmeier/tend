import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

const root = new URL("../../../../", import.meta.url).pathname
export const out = new URL("../../../../.cache/bd56-harness/", import.meta.url).pathname
export default defineConfig({
  root: new URL("./", import.meta.url).pathname,
  publicDir: `${root}packages/renderer/public`,
  base: "./",
  logLevel: "warn",
  build: { outDir: out, emptyOutDir: true, rolldownOptions: { input: new URL("./harness.html", import.meta.url).pathname } },
  plugins: [tailwindcss(), react()],
  resolve: { alias: { "tend/kit": `${root}packages/kit/src/index.ts`, "@ui": `${root}examples/ui` } },
})
