import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

export default defineConfig({
  root: new URL(".", import.meta.url).pathname,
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
