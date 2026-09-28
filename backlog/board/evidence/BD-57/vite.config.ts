import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

export default defineConfig({
  root: import.meta.dir,
  publicDir: new URL("../../../../packages/renderer/public", import.meta.url).pathname,
  base: "./",
  logLevel: "warn",
  build: { outDir: new URL("../../../../.cache/bd57-harness", import.meta.url).pathname, emptyOutDir: true,
    rolldownOptions: { input: new URL("./harness.html", import.meta.url).pathname } },
  plugins: [tailwindcss(), react()],
  resolve: { alias: { "tend/kit": new URL("../../../../packages/kit/src/index.ts", import.meta.url).pathname, "@ui": new URL("../../../../examples/ui", import.meta.url).pathname } },
})
