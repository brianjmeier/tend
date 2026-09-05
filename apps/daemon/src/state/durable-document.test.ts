import { expect, test } from "bun:test"
import { mkdtemp, readFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { createDurableDocument } from "./durable-document"
import { writeOwnerFile } from "./owner-file"

test("queued updates derive from committed state and publish only after save", async () => {
  let release!: () => void
  const gate = new Promise<void>((resolve) => { release = resolve })
  let started!: () => void
  const saving = new Promise<void>((resolve) => { started = resolve })
  const published: number[] = []
  const document = createDurableDocument({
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
  const document = createDurableDocument({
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
  const document = createDurableDocument({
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
  const document = createDurableDocument({ initial: 0, save: async () => {} })
  const admitted = document.update(() => 1)
  await document.close()
  expect(await admitted).toBe(1)
  await expect(document.update(() => 2)).rejects.toThrow("closed")
})
