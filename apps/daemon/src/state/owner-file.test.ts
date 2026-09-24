import { afterEach, expect, test } from "bun:test"
import { lstat, mkdtemp as createTemporaryDirectory, readFile, readdir, rename, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { OwnerFileCommitUncertainError, syncOwnerDirectory, writeOwnerFile } from "./owner-file"

const temporaryDirectories: string[] = []
const mkdtemp = async (prefix: string): Promise<string> => {
  const directory = await createTemporaryDirectory(prefix)
  temporaryDirectories.push(directory)
  return directory
}
afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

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

test("beforeReplace runs once the replacement is durable and before the target changes, so the standing file can be moved aside by name", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-owner-file-keep-"))
  const path = join(directory, "document")
  await writeFile(path, "old")
  const seen: string[] = []
  await writeOwnerFile(path, "next", 0o600, undefined, async () => {
    /* The standing file is untouched and the replacement is already on
       disk beside it, in its private temp. */
    expect(await readFile(path, "utf8")).toBe("old")
    const temps = (await readdir(directory)).filter((name) => name.endsWith(".tmp"))
    expect(temps).toHaveLength(1)
    expect(await readFile(join(directory, temps[0]!), "utf8")).toBe("next")
    await rename(path, `${path}.1`)
    seen.push("kept")
  })
  expect(seen).toEqual(["kept"])
  expect(await readFile(path, "utf8")).toBe("next")
  expect(await readFile(`${path}.1`, "utf8")).toBe("old")
  expect((await readdir(directory)).sort()).toEqual(["document", "document.1"])
  /* Two names, two inodes: never a link. */
  expect((await lstat(path)).ino).not.toBe((await lstat(`${path}.1`)).ino)
  expect((await lstat(path)).nlink).toBe(1)
})

test("a beforeReplace that throws leaves the target as it was and removes the temp: nothing replaced, nothing uncertain", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-owner-file-keep-failure-"))
  const path = join(directory, "document")
  await writeFile(path, "old")
  const failure = new Error("could not keep")
  const outcome = await writeOwnerFile(path, "next", 0o600, undefined, async () => { throw failure })
    .then(() => undefined, (error: unknown) => error)
  expect(outcome).toBe(failure)
  expect(await readFile(path, "utf8")).toBe("old")
  expect(await readdir(directory)).toEqual(["document"])
})
