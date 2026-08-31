import { existsSync, renameSync } from "node:fs"
import { join } from "node:path"

import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig, type Plugin } from "vite"

/* The arm serves the dist's root as the page: the one entry lands as
   index.html, whatever the source file is called. */
const indexAtTheRoot = (): Plugin => ({
  name: "tend-mobile-index",
  closeBundle: {
    order: "post",
    handler() {
      const dist = new URL("./dist-mobile/", import.meta.url).pathname
      if (existsSync(join(dist, "mobile.html"))) {
        renameSync(join(dist, "mobile.html"), join(dist, "index.html"))
      }
    },
  },
})

export default defineConfig({
  root: new URL(".", import.meta.url).pathname,
  /* Base-relative: the daemon serves the page at `/` at home and under
     `/h/<hostId>/` through the relay (a <base> tag says which). */
  base: "./",
  build: {
    outDir: "dist-mobile",
    emptyOutDir: true,
    rollupOptions: {
      input: new URL("./mobile.html", import.meta.url).pathname,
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
  plugins: [tailwindcss(), react(), indexAtTheRoot()],
  resolve: {
    alias: {
      "tend/ui": new URL("./src/tend-ui.tsx", import.meta.url).pathname,
      "@ui": new URL("../examples/ui", import.meta.url).pathname,
    },
  },
})
