import { dirname } from "node:path"
import { launchEnvironmentOf } from "../runtime/launch-environment"
import type { AttachmentBackend } from "../sessions/terminal-attachments"

export const TEST_LAUNCH_ENVIRONMENT = launchEnvironmentOf(() => ({ PATH: `${dirname(process.execPath)}:/usr/bin:/bin` }))

export const NO_ATTACHMENTS: AttachmentBackend = () => {
  throw new Error("This test daemon offers no terminal attachments.")
}
