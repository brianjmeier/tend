import { expect, test } from "bun:test"
import { Glob } from "bun"
import { join } from "node:path"

import { heapBytesOf } from "./heap-bytes"

const DAEMON_SOURCE = join(import.meta.dir, "..")

test("the heap size is the used heap the process reports", () => {
  expect(heapBytesOf({ memoryUsage: () => ({ heapUsed: 42 }) })()).toBe(42)
})

test("a memory read that throws answers null instead", () => {
  expect(heapBytesOf({ memoryUsage: () => { throw new Error("Failed to get memory usage") } })()).toBeNull()
})

test("no daemon code calls bun:jsc heapStats, which walks the whole heap and blocks the main thread", async () => {
  const callers: string[] = []
  for await (const path of new Glob("**/*.ts").scan(DAEMON_SOURCE)) {
    if (path.endsWith(".test.ts")) continue
    if (/\bheapStats\b/.test(await Bun.file(join(DAEMON_SOURCE, path)).text())) callers.push(path)
  }
  expect(callers).toEqual([])
})
