import { readFile } from "node:fs/promises"

import { longTextUpload } from "../../../../packages/protocol/src/long-message"
import { uploadMachineFile } from "../../../../packages/protocol/src/machine-file-upload"
import type { MachineFileStore } from "../machines/machine-files"
import type { AskTexts } from "./session-asks"

/** Long ask texts kept as text files in this machine's file store, each
 *  claimed by the asking session so it lasts as long as the session. */
export const machineAskTexts = (files: MachineFileStore, mintId: () => string): AskTexts => ({
  keep: async (sessionId, { field, text }) => {
    const file = await uploadMachineFile(files, files.machineId, longTextUpload(text, `ask-${field}-${mintId()}.txt`))
    await files.claim(sessionId, file)
    return file
  },
  read: async (file) => readFile(await files.resolve(file), "utf8"),
  pathOf: (file) => files.resolve(file),
})
