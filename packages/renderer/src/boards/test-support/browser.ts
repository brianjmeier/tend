import { test } from "bun:test"

const hasBrowser = process.platform === "darwin" || ["chromium", "chromium-browser", "google-chrome", "google-chrome-stable"].some((program) => Bun.which(program) !== null)

export const browserTest = test.skipIf(!hasBrowser)
