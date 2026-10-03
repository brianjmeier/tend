
import { join } from "node:path"

import { ensurePrivateDirectory } from "./lib/private-state"
import { readPrivateText, writePrivateText } from "./lib/private-text"

export const MEMORY_FILE = "assistant-memory.md"
export const MEMORY_AT_MOST = 64 * 1_024

const PRIVATE = "Day's assistant memory is not private owned state."

export type AssistantMemory = { recall: () => Promise<string>; remember: (text: string) => Promise<void> }

export const assistantMemoryAt = (root: string): AssistantMemory => ({
  recall: async () => readPrivateText(join(await ensurePrivateDirectory(root, PRIVATE), MEMORY_FILE), { maxBytes: MEMORY_AT_MOST, stateError: PRIVATE }),
  remember: async (text) => {
    if (Buffer.byteLength(text, "utf8") > MEMORY_AT_MOST) throw new Error(`Day's assistant memory holds at most ${MEMORY_AT_MOST / 1_024} KiB; keep what matters and write it again shorter.`)
    await writePrivateText(await ensurePrivateDirectory(root, PRIVATE), MEMORY_FILE, text, PRIVATE)
  },
})
