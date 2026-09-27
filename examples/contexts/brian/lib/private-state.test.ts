import { expect, test } from "bun:test"
import { constants } from "node:fs"
import { link, mkdtemp, open, rm, unlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { privateReadableFile } from "./private-state"

test("an open private snapshot remains readable after an atomic replacement unlinks its old name", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-private-read-"))
  const path = join(root, "state.json")
  try {
    await writeFile(path, "{}", { mode: 0o600 })
    const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
    try {
      await unlink(path)
      const info = await handle.stat()
      expect(info.nlink).toBe(0)
      expect(privateReadableFile(info, 1_024)).toBe(true)
      expect(await handle.readFile("utf8")).toBe("{}")
    } finally { await handle.close() }
  } finally { await rm(root, { recursive: true, force: true }) }
})

test("a hard-linked private file still fails the read guard", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-private-read-"))
  try {
    const path = join(root, "state.json")
    await writeFile(path, "{}", { mode: 0o600 })
    await link(path, join(root, "other.json"))
    const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
    try { expect(privateReadableFile(await handle.stat(), 1_024)).toBe(false) }
    finally { await handle.close() }
  } finally { await rm(root, { recursive: true, force: true }) }
})
