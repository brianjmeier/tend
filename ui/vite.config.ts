import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

export default defineConfig({
  root: new URL(".", import.meta.url).pathname,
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
      /* The chat prototype (chat-proto.html): /proto rides to the bridge
         that hosts one real `pi --mode rpc` (ui/chat-proto-bridge.ts). */
      "/proto": {
        target: `http://127.0.0.1:${process.env.CHAT_PROTO_PORT ?? 4519}`,
      },
    },
  },
  plugins: [tailwindcss(), react()],
  resolve: {
    alias: {
      "tend/ui": new URL("./src/tend-ui.tsx", import.meta.url).pathname,
      /* The template harness renders the shipped views, and those import
         their shared components the way a user's contexts do — the alias
         resolves to the `ui` directory beside the contexts root. */
      "@ui": new URL("../examples/ui", import.meta.url).pathname,
    },
  },
})
