import { expect, test } from "bun:test"
import { lstat, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { OwnerFileCommitUncertainError, syncOwnerDirectory, writeOwnerFile } from "./owner-file"

test("a private replacement is not acknowledged until its directory barrier completes", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-owner-file-"))
  const path = join(directory, "document")
  await writeFile(path, "old")
  let reached!: () => void
  const barrier = new Promise<void>((resolve) => { reached = resolve })
  let release!: () => void
  const gate = new Promise<void>((resolve) => { release = resolve })
  let acknowledged = false
  const saving = writeOwnerFile(path, "next", 0o600, async (parent) => {
    expect(parent).toBe(directory)
    reached()
    await gate
    await syncOwnerDirectory(parent)
  }).then(() => { acknowledged = true })
  await barrier
  expect(await readFile(path, "utf8")).toBe("next")
  expect((await lstat(path)).mode & 0o777).toBe(0o600)
  expect(acknowledged).toBe(false)
  release()
  await saving
  expect(acknowledged).toBe(true)
  expect(await readdir(directory)).toEqual(["document"])
})

for (const stage of ["open", "sync"] as const) {
  for (const code of ["EPERM", "EISDIR", "EINVAL"]) {
    test(`a directory ${stage} ${code} failure leaves the replacement unacknowledged`, async () => {
      const directory = await mkdtemp(join(tmpdir(), "tend-owner-file-failure-"))
      const path = join(directory, "document")
      await writeFile(path, "old")
      const failure = Object.assign(new Error(`directory ${stage} failed`), { code })
      let closed = false
      const outcome = await writeOwnerFile(path, "next", 0o600, (parent) =>
        syncOwnerDirectory(parent, async (openedPath) => {
          expect(openedPath).toBe(directory)
          if (stage === "open") throw failure
          return {
            sync: async () => { throw failure },
            close: async () => { closed = true },
          }
        }),
      ).then(() => undefined, (error: unknown) => error)

      expect(outcome).toBeInstanceOf(OwnerFileCommitUncertainError)
      expect((outcome as Error).cause).toBe(failure)
      expect(closed).toBe(stage === "sync")
      expect(await readFile(path, "utf8")).toBe("next")
      expect(await readdir(directory)).toEqual(["document"])
    })
  }
}
