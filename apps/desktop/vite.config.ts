import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

import { buildMetadataDefine } from "../../tooling/build/build-id"
import { codeSplitting } from "../../tooling/build/vite-chunks"
import { isolatedFrameFilesPlugin } from "../../tooling/build/isolated-frame-files"

export default defineConfig({
  root: new URL("./", import.meta.url).pathname,
  define: buildMetadataDefine(process.env.TEND_BUILD_METADATA),
  publicDir: new URL("../../packages/renderer/public", import.meta.url).pathname,
  build: {
    rolldownOptions: {
      input: {
        app: new URL("./index.html", import.meta.url).pathname,
        isolatedView: new URL("./isolated-view.html", import.meta.url).pathname,
      },
      output: { codeSplitting },
    },
  },
  server: {
    proxy: {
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
  plugins: [tailwindcss(), react(), isolatedFrameFilesPlugin()],
  resolve: {
    alias: {
      "tend/kit": new URL("../../packages/kit/src/index.ts", import.meta.url).pathname,
      "@ui": new URL("../../examples/ui", import.meta.url).pathname,
    },
  },
})
