import { test } from "bun:test"

const hasBrowser = process.platform === "darwin" || ["chromium", "chromium-browser", "google-chrome", "google-chrome-stable"].some((program) => Bun.which(program) !== null)

if (!hasBrowser && process.env.RUNNER_ENVIRONMENT === "github-hosted") throw new Error("Board export tests require Chrome or Chromium on this runner.")

export const browserTest = test.skipIf(!hasBrowser)
