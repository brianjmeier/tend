import { join } from "node:path"
import { mergeConfig } from "vite"
import mobile from "../../../apps/mobile/web/vite.config"

const root = process.env.TEND_RULES_LAB_ROOT
const socket = process.env.TEND_LIVE_SOCKET
if (root === undefined || socket === undefined || !/^\/private\/tmp\/tend-rules-lab-[A-Za-z0-9]{6}\/tend\.sock$/.test(socket)) {
  throw new Error("The isolated renderer needs its owned lab root and short private daemon socket.")
}

export default mergeConfig(mobile, {
  cacheDir: join(root, "vite-cache"),
  server: {
    watch: {
      ignored: [
        "**/.cache/rules-engine-lab/**",
        "**/node_modules/.vite/**",
        "**/examples/stations/brian/**",
        "**/tooling/visual/**",
      ],
    },
  },
})
