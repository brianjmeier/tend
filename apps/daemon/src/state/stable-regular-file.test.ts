import { expect, test } from "bun:test"
import { renameSync } from "node:fs"
import { rm, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { readStableRegularFile } from "./stable-regular-file"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

test("stable regular-file custody rejects a standing path replaced after open", async () => {
  const root = await temporary.create("tend-stable-file-")
  const path = join(root, "manifest")
  const replacement = join(root, "replacement")
  await Promise.all([
    writeFile(path, "original", { mode: 0o600 }),
    writeFile(replacement, "replacement", { mode: 0o600 }),
  ])

  try {
    await expect(
      readStableRegularFile({
        path,
        maximumSize: 64,
        accepts: () => {
          renameSync(replacement, path)
          return true
        },
        refused: () => new Error("refused"),
      }),
    ).rejects.toThrow("refused")
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
