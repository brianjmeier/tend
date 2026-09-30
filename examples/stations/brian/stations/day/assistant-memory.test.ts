import { afterEach, beforeEach, expect, test } from "bun:test"
import { mkdtemp, rm, stat } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { assistantMemoryAt, MEMORY_AT_MOST, MEMORY_FILE } from "./assistant-memory"

let root = ""
beforeEach(async () => { root = join(await mkdtemp(join(tmpdir(), "day-memory-")), "day") })
afterEach(async () => { await rm(join(root, ".."), { recursive: true, force: true }) })

test("the memory is empty until the assistant writes it, then reads back whole", async () => {
  const memory = assistantMemoryAt(root)
  expect(await memory.recall()).toBe("")
  await memory.remember("# Brian\n\n- Mornings: review first.\n")
  expect(await memory.recall()).toBe("# Brian\n\n- Mornings: review first.\n")
  await memory.remember("# Brian\n\n- Mornings: build first.\n")
  expect(await assistantMemoryAt(root).recall()).toBe("# Brian\n\n- Mornings: build first.\n")
})

test("the file is private to Brian", async () => {
  await assistantMemoryAt(root).remember("kept")
  expect((await stat(join(root, MEMORY_FILE))).mode & 0o777).toBe(0o600)
  expect((await stat(root)).mode & 0o777).toBe(0o700)
})

test("a memory past 64 KiB is refused and the old one stands", async () => {
  const memory = assistantMemoryAt(root)
  await memory.remember("kept")
  await expect(memory.remember("x".repeat(MEMORY_AT_MOST + 1))).rejects.toThrow("at most 64 KiB")
  expect(await memory.recall()).toBe("kept")
})
