import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

import { codeSplitting } from "../../tooling/build/vite-chunks"

export default defineConfig({
  root: new URL("./", import.meta.url).pathname,
  publicDir: new URL("../../packages/renderer/public", import.meta.url).pathname,
  build: {
    /* Mermaid rides in chunks of its own, behind the board's lazy import (BD-53). */
    rolldownOptions: { output: { codeSplitting } },
  },
  server: {
    proxy: {
      /* The live harness (live.html): /v1 rides straight to the local
         daemon's unix socket, so a browser tab stays same-origin while
         speaking the real board stream and RPC routes. */
      "/v1": {
        target: {
          socketPath:
            process.env.TEND_LIVE_SOCKET ??
            `${process.env.HOME}/Library/Application Support/dev.michiadas.tend/tend.sock`,
          host: "tend.local",
          port: 0,
        } as never,
      },
    },
  },
  plugins: [tailwindcss(), react()],
  resolve: {
    alias: {
      "tend/kit": new URL("../../packages/kit/src/index.ts", import.meta.url).pathname,
      /* The template harness renders the shipped views, and those import
         their shared components the way a user's stations do — the alias
         resolves to the `ui` directory beside the stations root. */
      "@ui": new URL("../../examples/ui", import.meta.url).pathname,
    },
  },
})
