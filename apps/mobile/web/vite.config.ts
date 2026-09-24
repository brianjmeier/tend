import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

import { codeSplitting } from "../../../tooling/build/vite-chunks"

export default defineConfig({
  root: new URL("./", import.meta.url).pathname,
  publicDir: new URL("../../../packages/renderer/public", import.meta.url).pathname,
  /* Base-relative: the daemon serves the page at `/` at home and under
     `/h/<hostId>/` through the relay (a <base> tag says which). */
  base: "./",
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rolldownOptions: {
      input: {
        app: new URL("./index.html", import.meta.url).pathname,
        isolatedView: new URL("./isolated-view.html", import.meta.url).pathname,
      },
      /* Mermaid rides in chunks of its own, behind the board's lazy import (BD-53). */
      output: { codeSplitting },
    },
  },
  server: {
    proxy: {
      /* dev:mobile against the local socket — the pairing route does not
         exist on the socket, so only a remembered credential-less session
         renders past the screen there; the arm is the real door. */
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
      "@ui": new URL("../../../examples/ui", import.meta.url).pathname,
    },
  },
})
