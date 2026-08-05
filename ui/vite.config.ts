import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

export default defineConfig({
  root: new URL(".", import.meta.url).pathname,
  plugins: [react()],
  resolve: {
    alias: {
      "tend/ui": new URL("./src/tend-ui.tsx", import.meta.url).pathname,
    },
  },
})
