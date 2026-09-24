import { afterAll as removeTemporaryDirectoriesAfterAll } from "bun:test"
import { rm as removeTemporaryDirectory } from "node:fs/promises"

const createdTemporaryDirectories: string[] = []
const mkdtemp = async (prefix: string): Promise<string> => {
  const directory = await createTemporaryDirectory(prefix)
  createdTemporaryDirectories.push(directory)
  return directory
}

import { beforeEach, afterEach as afterRuntimeTest } from "bun:test"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { expect, test } from "bun:test"
import { mkdtemp as createTemporaryDirectory, readFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { createDurableDocument } from "./durable-document"
import { writeOwnerFile } from "./owner-file"

let runtime: DaemonRuntime
beforeEach(() => { runtime = createDaemonRuntime() })
afterRuntimeTest(async () => { await runtime.dispose() })

test("queued updates derive from committed state and publish only after save", async () => {
  let release!: () => void
  const gate = new Promise<void>((resolve) => { release = resolve })
  let started!: () => void
  const saving = new Promise<void>((resolve) => { started = resolve })
  const published: number[] = []
  const document = createDurableDocument({ scope: runtime.scope("writer"),
    initial: 0,
    save: async (next) => {
      if (next === 1) { started(); await gate }
    },
  })
  const first = document.update((current) => current + 1, (next) => published.push(next))
  const second = document.update((current) => current + 1, (next) => published.push(next))
  await saving
  expect(document.current()).toBe(0)
  expect(published).toEqual([])
  release()
  expect(await Promise.all([first, second])).toEqual([1, 2])
  expect(published).toEqual([1, 2])
  await document.close()
})

test("a rejected save leaves no speculative state for the next update", async () => {
  let attempts = 0
  const document = createDurableDocument({ scope: runtime.scope("writer"),
    initial: 0,
    save: async () => { if (++attempts === 1) throw new Error("refused") },
  })
  const failed = document.update(() => 99)
  const next = document.update((current) => current + 1)
  await expect(failed).rejects.toThrow("refused")
  expect(await next).toBe(1)
  expect(document.current()).toBe(1)
  await document.close()
})

test("an uncertain replacement fences queued writes until the document is reopened", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-durable-document-"))
  const path = join(directory, "document.json")
  let attempts = 0
  const document = createDurableDocument({ scope: runtime.scope("writer"),
    initial: 0,
    save: async (next) => {
      attempts += 1
      await writeOwnerFile(path, JSON.stringify(next), 0o600, async () => {
        throw new Error("directory sync failed")
      })
    },
  })
  const first = document.update(() => 1)
  const queued = document.update(() => 2)
  await expect(first).rejects.toThrow("could not be confirmed durable")
  await expect(queued).rejects.toThrow("could not be confirmed durable")
  expect(document.current()).toBe(0)
  expect(await readFile(path, "utf8")).toBe("1")
  expect(attempts).toBe(1)
  await document.close()
})

test("closing drains admitted work and refuses later updates", async () => {
  const document = createDurableDocument({ scope: runtime.scope("writer"), initial: 0, save: async () => {} })
  const admitted = document.update(() => 1)
  await document.close()
  expect(await admitted).toBe(1)
  await expect(document.update(() => 2)).rejects.toThrow("closed")
})


test("root closure joins every accepted save and publication and closes admission", async () => {
  const entered = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  const published: number[] = []
  const document = createDurableDocument({ scope: runtime.scope("writer"), initial: 0,
    save: async (next) => { if (next === 1) { entered.resolve(); await release.promise } },
  })
  const first = document.update(() => 1, value => { published.push(value) })
  const second = document.update(value => value + 1, value => { published.push(value) })
  await entered.promise
  let closed = false
  const closing = runtime.dispose().then(() => { closed = true })
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(closed).toBe(false)
  const refused = document.update(() => 3).catch(error => error)
  release.resolve()
  expect(await Promise.all([first, second])).toEqual([1, 2])
  await closing
  expect(await refused).toBeInstanceOf(Error)
  expect(published).toEqual([1, 2])
})

test("failed revisions and non-Error saves preserve their original rejection without poisoning the FIFO", async () => {
  let failSave = true
  const document = createDurableDocument({ scope: runtime.scope("writer"), initial: 0,
    save: async () => { if (failSave) { failSave = false; throw undefined } },
  })
  const reviseFailure = document.update(() => { throw null }).then(() => "accepted", error => error)
  const saveFailure = document.update(() => 1).then(() => "accepted", error => error)
  const accepted = document.update(value => value + 2)
  await document.close()
  expect(await reviseFailure).toBeNull()
  expect(await saveFailure).toBeUndefined()
  expect(await accepted).toBe(2)
})

test("writer phase keeps accepting publications while earlier owners drain", async () => {
  const published: number[] = []
  const document = createDurableDocument({ scope: runtime.scope("writer"), initial: 0, save: async () => {} })
  runtime.own(async () => { await document.update(() => 1, value => { published.push(value) }) }, "sessions")
  await runtime.dispose()
  expect(published).toEqual([1])
  await expect(document.update(() => 2)).rejects.toThrow("closed")
})

test("repeated durable lifetimes retire their workers from the owning scope", async () => {
  const owner = runtime.scope("writer")
  for (let cycle = 0; cycle < 40; cycle += 1) {
    const document = createDurableDocument({ scope: owner, initial: 0, save: async () => {} })
    const revisions = Array.from({ length: 10 }, () => document.update(value => value + 1))
    await document.close()
    expect(await revisions.at(-1)).toBe(10)
    expect(owner.activeChildren).toBe(0)
  }
})

removeTemporaryDirectoriesAfterAll(async () => {
  await Promise.all(createdTemporaryDirectories.splice(0).map((directory) => removeTemporaryDirectory(directory, { recursive: true, force: true })))
})
