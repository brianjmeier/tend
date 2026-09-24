import { afterEach, describe, expect, test } from "bun:test"
import { getEventListeners } from "node:events"
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { truncate } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Readable } from "node:stream"

import type { ConversationItem, ConversationTransport } from "../../../../packages/tend/src/index"
import { fakeAgentTransport } from "../../../../packages/tend/src/testing"
import {
  RESTING_TRANSCRIPT_MAX_BYTES,
  TRANSCRIPT_MAX_ROWS,
  TranscriptReadCancelled,
  readRestingTail,
  readRestingTranscript,
  type TranscriptFileHandle,
  type TranscriptFileOps,
  type TranscriptFileStat,
} from "./conversation-host"
import { captureTranscriptAccess } from "./transcript-access"
import { until } from "./test-support/waits"

const directories: string[] = []
const store = (): string => {
  const directory = mkdtempSync(join(tmpdir(), "tend-resting-transcript-"))
  directories.push(directory)
  return directory
}

afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

const item = (text: string): ConversationItem => ({ role: "user", parts: [{ kind: "text", text }] })
const row = (text: string, cursor: string): SelectRow => ({ item: item(text), cursor })

const writeLines = (path: string, lines: readonly unknown[]): void => {
  writeFileSync(path, `${lines.map(line => JSON.stringify(line)).join("\n")}\n`)
}

type SelectRow = { readonly item: ConversationItem; readonly cursor: string }
type Select = NonNullable<ConversationTransport["transcript"]>["select"]

const transportWith = (file: (stateDir: string) => string, select: Select): ConversationTransport => ({
  kind: "child",
  framing: "ndjson",
  probe: [{ kind: "describe" }],
  encode: () => [],
  decode: (_frame, memo) => ({ events: [], memo }),
  transcript: { file, select },
})

const sessionFile = (stateDir: string): string => join(stateDir, "session.jsonl")

/** Pages a synthetic line list by index; the cursor is the index of the
 *  last row the page carried. */
const indexSelect: Select = (lines, page) => {
  const from = page.cursor === undefined ? 0 : Number(page.cursor) + 1
  const items = lines
    .slice(from, from + page.limit)
    .map((_line, offset) => row(`line ${String(from + offset)}`, String(from + offset)))
  const hasMore = from + items.length < lines.length
  return { items, ...(hasMore ? { next: String(from + items.length - 1) } : {}) }
}

/** A select driven by an explicit page list, in order; the last page
 *  repeats so a runaway read cannot loop forever. */
const pageSelect = (pages: readonly { items: readonly SelectRow[]; next?: string }[]): Select => {
  let at = 0
  return () => {
    const page = pages[Math.min(at, pages.length - 1)]!
    at += 1
    return page
  }
}

const numberLines = (count: number): unknown[] => Array.from({ length: count }, (_, index) => index)

const standingOf = (over: Partial<TranscriptFileStat> = {}): TranscriptFileStat => ({
  dev: 1,
  ino: 1,
  size: 0,
  isFile: true,
  ...over,
})

const streamOf = (chunks: readonly string[]): Readable => Readable.from(chunks.map((text) => Buffer.from(text)))

const handleOf = (
  over: Omit<Partial<TranscriptFileHandle>, "stat"> & { readonly stat?: TranscriptFileStat; readonly chunks?: readonly string[] } = {},
): TranscriptFileHandle => {
  const { stat, chunks, ...rest } = over
  return {
    stat: async () => stat ?? standingOf(),
    stream: () => streamOf(chunks ?? []),
    close: async () => {},
    ...rest,
  }
}

const opsOf = (over: Partial<TranscriptFileOps> = {}): TranscriptFileOps => ({
  lstat: async () => standingOf(),
  realpath: async (path) => path,
  openNoFollow: async () => handleOf(),
  ...over,
})

/** A source whose teardown is held open until the test releases it: the fake
 *  `_destroy` captures its callback instead of completing, so a read that has
 *  begun destroying its streams has not finished doing so. It mirrors the
 *  daemon's `autoClose: false` read: `overflow` never ends and pushes past any
 *  small byte budget, `eof` ends after one line and waits for an explicit
 *  destroy. Nothing here sleeps; the callback is released by hand. */
const heldSource = (mode: "overflow" | "eof"): {
  readonly stream: Readable
  readonly armed: Promise<void>
  readonly release: (error?: Error) => void
} => {
  let release: (error?: Error) => void = () => {}
  const armed = Promise.withResolvers<void>()
  const stream = new Readable({
    autoDestroy: false,
    read() {
      if (mode === "eof") {
        this.push(Buffer.from("{}\n"))
        this.push(null)
        return
      }
      this.push(Buffer.alloc(20))
    },
    destroy(_error, done) {
      release = (error) => { done(error) }
      armed.resolve()
    },
  })
  return { stream, armed: armed.promise, release: (error) => release(error) }
}

test("a resting read follows the transport's pages to exhaustion in order", async () => {
  const stateDir = store()
  writeLines(sessionFile(stateDir), numberLines(2_500))
  const rows = await readRestingTranscript({ stateDir }, transportWith(sessionFile, indexSelect))
  expect(rows).toHaveLength(2_500)
  expect(rows.map(entry => entry.cursor)).toEqual(Array.from({ length: 2_500 }, (_, index) => String(index)))
})

test("a read that lands exactly on the row bound succeeds when the program is exhausted", async () => {
  const stateDir = store()
  writeLines(sessionFile(stateDir), numberLines(TRANSCRIPT_MAX_ROWS))
  const rows = await readRestingTranscript({ stateDir }, transportWith(sessionFile, indexSelect))
  expect(rows).toHaveLength(TRANSCRIPT_MAX_ROWS)
})

test("a read one row past the bound refuses whole rather than truncating", async () => {
  const stateDir = store()
  writeLines(sessionFile(stateDir), numberLines(TRANSCRIPT_MAX_ROWS + 1))
  await expect(readRestingTranscript({ stateDir }, transportWith(sessionFile, indexSelect)))
    .rejects.toMatchObject({ code: "resource-limit" })
})

test("a carry's tail read past the row bound keeps the most recent rows and counts the oldest it let go, naming the file", async () => {
  const stateDir = store()
  writeLines(sessionFile(stateDir), numberLines(TRANSCRIPT_MAX_ROWS + 7))
  const read = await readRestingTail({ stateDir }, transportWith(sessionFile, indexSelect))
  expect(read.rows).toHaveLength(TRANSCRIPT_MAX_ROWS)
  expect(read.rows[0]!.cursor).toBe("7")
  expect(read.rows.at(-1)!.cursor).toBe(String(TRANSCRIPT_MAX_ROWS + 6))
  expect(read.unread).toEqual({ lines: 0, rows: 7, source: sessionFile(stateDir) })
})

test("a carry's tail read of a source past the byte bound keeps its most recent lines and counts the rest; within both bounds it says nothing was let go", async () => {
  const stateDir = store()
  const content = "1\n2\n3\n4\n"
  writeFileSync(sessionFile(stateDir), content)
  /* Room for the last two lines only: the whole-or-refuse read refuses,
     the tail read keeps them and counts the two before. */
  await expect(readRestingTranscript({ stateDir }, transportWith(sessionFile, indexSelect), { maxBytes: 4 }))
    .rejects.toMatchObject({ code: "resource-limit" })
  const tail = await readRestingTail({ stateDir }, transportWith(sessionFile, indexSelect), { maxBytes: 4 })
  expect(tail.rows).toHaveLength(2)
  expect(tail.unread).toEqual({ lines: 2, rows: 0, source: sessionFile(stateDir) })
  const whole = await readRestingTail({ stateDir }, transportWith(sessionFile, indexSelect), { maxBytes: Buffer.byteLength(content) })
  expect(whole.rows).toHaveLength(4)
  expect(whole.unread).toBeUndefined()
})

test("a carry's tail read still refuses what is not a bound: a malformed page and a path outside its roots", async () => {
  const stateDir = store()
  writeLines(sessionFile(stateDir), [0])
  await expect(readRestingTail({ stateDir }, transportWith(sessionFile, pageSelect([{ items: "no" as unknown as SelectRow[] }]))))
    .rejects.toMatchObject({ code: "invalid-cursor" })
  await expect(readRestingTail({ stateDir }, transportWith(() => join(store(), "session.jsonl"), indexSelect)))
    .rejects.toMatchObject({ code: "resource-limit" })
})

test("a page that lands exactly on the row bound and still claims more refuses whole", async () => {
  const stateDir = store()
  writeLines(sessionFile(stateDir), [0])
  const full = Array.from({ length: TRANSCRIPT_MAX_ROWS }, (_, index) => row(`row ${String(index)}`, String(index)))
  await expect(readRestingTranscript({ stateDir }, transportWith(sessionFile, pageSelect([
    { items: full, next: "more" },
  ])))).rejects.toMatchObject({ code: "resource-limit" })
})

test("a page that lands exactly on the row bound and claims more refuses even when the next page would be empty", async () => {
  const stateDir = store()
  writeLines(sessionFile(stateDir), [0])
  const full = Array.from({ length: TRANSCRIPT_MAX_ROWS }, (_, index) => row(`row ${String(index)}`, String(index)))
  await expect(readRestingTranscript({ stateDir }, transportWith(sessionFile, pageSelect([
    { items: full, next: "more" },
    { items: [] },
  ])))).rejects.toMatchObject({ code: "resource-limit" })
})

test("a continuation that repeats its own cursor refuses", async () => {
  const stateDir = store()
  writeLines(sessionFile(stateDir), [0])
  await expect(readRestingTranscript({ stateDir }, transportWith(sessionFile, pageSelect([
    { items: [row("one", "same")], next: "same" },
    { items: [row("two", "same")], next: "same" },
  ])))).rejects.toMatchObject({ code: "invalid-cursor" })
})

test("a continuation that revisits any earlier cursor refuses", async () => {
  const stateDir = store()
  writeLines(sessionFile(stateDir), [0])
  await expect(readRestingTranscript({ stateDir }, transportWith(sessionFile, pageSelect([
    { items: [row("one", "a")], next: "a" },
    { items: [row("two", "b")], next: "b" },
    { items: [row("three", "a")], next: "a" },
  ])))).rejects.toMatchObject({ code: "invalid-cursor" })
})

test("an empty page that still claims more refuses", async () => {
  const stateDir = store()
  writeLines(sessionFile(stateDir), [0])
  await expect(readRestingTranscript({ stateDir }, transportWith(sessionFile, pageSelect([
    { items: [], next: "a" },
  ])))).rejects.toMatchObject({ code: "invalid-cursor" })
})

test("an empty continuation after a nonempty page refuses", async () => {
  const stateDir = store()
  writeLines(sessionFile(stateDir), [0])
  await expect(readRestingTranscript({ stateDir }, transportWith(sessionFile, pageSelect([
    { items: [row("one", "a")], next: "a" },
    { items: [], next: "b" },
  ])))).rejects.toMatchObject({ code: "invalid-cursor" })
})

test("an empty terminal page after a nonempty page completes the read", async () => {
  const stateDir = store()
  writeLines(sessionFile(stateDir), [0])
  const rows = await readRestingTranscript({ stateDir }, transportWith(sessionFile, pageSelect([
    { items: [row("one", "a")], next: "a" },
    { items: [] },
  ])))
  expect(rows.map(entry => entry.cursor)).toEqual(["a"])
})

test("a malformed page refuses instead of showing a partial transcript", async () => {
  const stateDir = store()
  writeLines(sessionFile(stateDir), [0])
  const itemsNotArray = { items: "not-an-array" as unknown as SelectRow[], next: "a" }
  await expect(readRestingTranscript({ stateDir }, transportWith(sessionFile, pageSelect([itemsNotArray]))))
    .rejects.toMatchObject({ code: "invalid-cursor" })
  const nextNotString = { items: [row("one", "a")], next: 7 as unknown as string }
  await expect(readRestingTranscript({ stateDir }, transportWith(sessionFile, pageSelect([nextNotString]))))
    .rejects.toMatchObject({ code: "invalid-cursor" })
  const noPage: Select = () => undefined as unknown as ReturnType<Select>
  await expect(readRestingTranscript({ stateDir }, transportWith(sessionFile, noPage)))
    .rejects.toMatchObject({ code: "invalid-cursor" })
})

test("a missing file or an absent transcript reads legitimately empty", async () => {
  const stateDir = store()
  expect(await readRestingTranscript({ stateDir }, transportWith(sessionFile, indexSelect))).toEqual([])
  const { transcript: _none, ...silent } = transportWith(sessionFile, indexSelect)
  expect(await readRestingTranscript({ stateDir }, silent)).toEqual([])
})

test("a transport that names a file outside its state directory refuses rather than reading empty", async () => {
  const stateDir = store()
  const elsewhere = store()
  writeLines(join(elsewhere, "session.jsonl"), [0])
  const outside = (): string => join(elsewhere, "session.jsonl")
  await expect(readRestingTranscript({ stateDir }, transportWith(outside, indexSelect)))
    .rejects.toMatchObject({ code: "resource-limit" })
})

test("a non-regular file refuses rather than passing for an empty history", async () => {
  const stateDir = store()
  mkdirSync(sessionFile(stateDir))
  await expect(readRestingTranscript({ stateDir }, transportWith(sessionFile, indexSelect)))
    .rejects.toMatchObject({ code: "resource-limit" })
})

test("a source file past the 64 MiB budget refuses", async () => {
  const stateDir = store()
  writeFileSync(sessionFile(stateDir), "")
  await truncate(sessionFile(stateDir), RESTING_TRANSCRIPT_MAX_BYTES + 1)
  await expect(readRestingTranscript({ stateDir }, transportWith(sessionFile, indexSelect)))
    .rejects.toMatchObject({ code: "resource-limit" })
})

test("a permission failure refuses rather than passing for an empty history", async () => {
  const stateDir = store()
  writeLines(sessionFile(stateDir), [0])
  chmodSync(sessionFile(stateDir), 0o000)
  await expect(readRestingTranscript({ stateDir }, transportWith(sessionFile, indexSelect)))
    .rejects.toMatchObject({ code: "resource-limit" })
})

test("a final symlink refuses and its target is never read", async () => {
  const stateDir = store()
  const elsewhere = store()
  const secret = join(elsewhere, "secret.jsonl")
  writeLines(secret, [{ secret: "external sentinel" }])
  symlinkSync(secret, sessionFile(stateDir))
  await expect(readRestingTranscript({ stateDir }, transportWith(sessionFile, indexSelect)))
    .rejects.toMatchObject({ code: "resource-limit" })
})

test("a symlinked subdirectory escaping the state directory refuses and its target is never read", async () => {
  const stateDir = store()
  const elsewhere = store()
  writeLines(join(elsewhere, "secret.jsonl"), [{ secret: "external sentinel" }])
  mkdirSync(join(stateDir, "nested"))
  symlinkSync(elsewhere, join(stateDir, "nested", "escape"))
  const file = (directory: string): string => join(directory, "nested", "escape", "secret.jsonl")
  await expect(readRestingTranscript({ stateDir }, transportWith(file, indexSelect)))
    .rejects.toMatchObject({ code: "resource-limit" })
})

test("a regular file in a nested directory inside the state directory reads", async () => {
  const stateDir = store()
  mkdirSync(join(stateDir, "nested"))
  writeLines(join(stateDir, "nested", "session.jsonl"), numberLines(2))
  const file = (directory: string): string => join(directory, "nested", "session.jsonl")
  const rows = await readRestingTranscript({ stateDir }, transportWith(file, indexSelect))
  expect(rows.map(entry => entry.cursor)).toEqual(["0", "1"])
})

test("a line the daemon cannot parse is skipped, not fatal", async () => {
  const stateDir = store()
  writeFileSync(sessionFile(stateDir), "not json\n{\"n\":1}\n\n{\"n\":2}\n")
  const rows = await readRestingTranscript({ stateDir }, transportWith(sessionFile, indexSelect))
  expect(rows).toHaveLength(2)
})

test("the raw-chunk byte budget accepts the exact limit and refuses one byte over", async () => {
  const stateDir = store()
  const content = "1\n2\n"
  writeFileSync(sessionFile(stateDir), content)
  const rows = await readRestingTranscript({ stateDir }, transportWith(sessionFile, indexSelect), { maxBytes: Buffer.byteLength(content) })
  expect(rows.map(entry => entry.cursor)).toEqual(["0", "1"])
  await expect(readRestingTranscript({ stateDir }, transportWith(sessionFile, indexSelect), { maxBytes: Buffer.byteLength(content) - 1 }))
    .rejects.toMatchObject({ code: "resource-limit" })
})

test("the byte budget counts CRLF bytes and a file with no final newline", async () => {
  const stateDir = store()
  const crlf = "1\r\n2\r\n"
  writeFileSync(sessionFile(stateDir), crlf)
  expect(await readRestingTranscript({ stateDir }, transportWith(sessionFile, indexSelect), { maxBytes: Buffer.byteLength(crlf) }))
    .toHaveLength(2)
  await expect(readRestingTranscript({ stateDir }, transportWith(sessionFile, indexSelect), { maxBytes: Buffer.byteLength(crlf) - 1 }))
    .rejects.toMatchObject({ code: "resource-limit" })
  const noNewline = "1\n2"
  writeFileSync(sessionFile(stateDir), noNewline)
  expect(await readRestingTranscript({ stateDir }, transportWith(sessionFile, indexSelect), { maxBytes: Buffer.byteLength(noNewline) }))
    .toHaveLength(2)
  await expect(readRestingTranscript({ stateDir }, transportWith(sessionFile, indexSelect), { maxBytes: Buffer.byteLength(noNewline) - 1 }))
    .rejects.toMatchObject({ code: "resource-limit" })
})

test("the runtime chunk counter is authoritative over the stat: a grown file refuses", async () => {
  const stateDir = store()
  const ops = opsOf({
    lstat: async () => standingOf({ size: 1 }),
    openNoFollow: async () => handleOf({ stat: standingOf({ size: 1 }), chunks: [`{"secret":"external sentinel"}${"x".repeat(200)}`] }),
  })
  await expect(readRestingTranscript({ stateDir }, transportWith(sessionFile, indexSelect), { ops, maxBytes: 16 }))
    .rejects.toMatchObject({ code: "resource-limit" })
})

test("an unterminated line that grows past the budget refuses without buffering it whole", async () => {
  const stateDir = store()
  const ops = opsOf({
    openNoFollow: async () => handleOf({ chunks: ["unterminated".repeat(50)] }),
  })
  await expect(readRestingTranscript({ stateDir }, transportWith(sessionFile, indexSelect), { ops, maxBytes: 32 }))
    .rejects.toMatchObject({ code: "resource-limit" })
})

test("an I/O failure while streaming refuses rather than passing for a partial history", async () => {
  const stateDir = store()
  const failing = (): Readable => Readable.from((async function* () {
    yield Buffer.from("1\n")
    throw new Error("the read failed")
  })())
  const ops = opsOf({ openNoFollow: async () => handleOf({ stream: failing }) })
  await expect(readRestingTranscript({ stateDir }, transportWith(sessionFile, indexSelect), { ops }))
    .rejects.toMatchObject({ code: "resource-limit" })
})

test("a file swapped for another between the check and the open refuses; the other file is never read", async () => {
  const stateDir = store()
  const ops = opsOf({
    lstat: async () => standingOf({ dev: 1, ino: 1, size: 4 }),
    openNoFollow: async () => handleOf({ stat: standingOf({ dev: 2, ino: 2, size: 4 }), chunks: ["external sentinel"] }),
  })
  await expect(readRestingTranscript({ stateDir }, transportWith(sessionFile, indexSelect), { ops }))
    .rejects.toMatchObject({ code: "resource-limit" })
})

test("a final component swapped for a symlink between the check and the open refuses", async () => {
  const stateDir = store()
  const ops = opsOf({
    lstat: async () => standingOf({ dev: 1, ino: 1, size: 4 }),
    openNoFollow: async () => {
      const error = new Error("too many symbolic links") as NodeJS.ErrnoException
      error.code = "ELOOP"
      throw error
    },
  })
  await expect(readRestingTranscript({ stateDir }, transportWith(sessionFile, indexSelect), { ops }))
    .rejects.toMatchObject({ code: "resource-limit" })
})

test("an ancestor swapped out of the state directory between the check and the read refuses", async () => {
  const stateDir = store()
  let fileResolutions = 0
  const ops = opsOf({
    realpath: async (path) => {
      if (path === stateDir) return stateDir
      fileResolutions += 1
      return fileResolutions === 1 ? sessionFile(stateDir) : join(store(), "session.jsonl")
    },
  })
  await expect(readRestingTranscript({ stateDir }, transportWith(sessionFile, indexSelect), { ops }))
    .rejects.toMatchObject({ code: "resource-limit" })
})

test("a missing transcript is empty, but a path that cannot be resolved is a refusal", async () => {
  const stateDir = store()
  expect(await readRestingTranscript({ stateDir }, transportWith(sessionFile, indexSelect), { ops: opsOf({
    lstat: async () => { const error = new Error("missing") as NodeJS.ErrnoException; error.code = "ENOENT"; throw error },
  }) })).toEqual([])
  await expect(readRestingTranscript({ stateDir }, transportWith(sessionFile, indexSelect), { ops: opsOf({
    lstat: async () => { const error = new Error("loop") as NodeJS.ErrnoException; error.code = "ELOOP"; throw error },
  }) })).rejects.toMatchObject({ code: "resource-limit" })
})

test("a close failure on an otherwise finished read refuses, closing exactly once", async () => {
  const stateDir = store()
  writeLines(sessionFile(stateDir), [0])
  let closes = 0
  const ops = opsOf({ openNoFollow: async () => handleOf({
    chunks: ["1\n"],
    close: async () => { closes += 1; throw new Error("the descriptor did not close") },
  }) })
  await expect(readRestingTranscript({ stateDir }, transportWith(sessionFile, indexSelect), { ops }))
    .rejects.toMatchObject({ code: "resource-limit" })
  expect(closes).toBe(1)
})

test("a primary read failure and a close failure both survive, closing exactly once", async () => {
  const stateDir = store()
  writeLines(sessionFile(stateDir), [0])
  let closes = 0
  const ops = opsOf({ openNoFollow: async () => handleOf({
    chunks: ["unterminated".repeat(50)],
    close: async () => { closes += 1; throw new Error("the descriptor did not close") },
  }) })
  let caught: unknown
  try {
    await readRestingTranscript({ stateDir }, transportWith(sessionFile, indexSelect), { ops, maxBytes: 32 })
  } catch (error) {
    caught = error
  }
  expect(caught).toBeInstanceOf(AggregateError)
  const failures = (caught as AggregateError).errors
  expect(failures[0]).toMatchObject({ code: "resource-limit" })
  expect(String(failures[1])).toContain("the descriptor did not close")
  expect(closes).toBe(1)
})

test("a failed identity check and a close failure both survive, closing exactly once", async () => {
  const stateDir = store()
  writeLines(sessionFile(stateDir), [0])
  let closes = 0
  const ops = opsOf({
    lstat: async () => standingOf({ dev: 1, ino: 1, size: 4 }),
    openNoFollow: async () => handleOf({
      stat: standingOf({ dev: 2, ino: 2, size: 4 }),
      close: async () => { closes += 1; throw new Error("the descriptor did not close") },
    }),
  })
  let caught: unknown
  try {
    await readRestingTranscript({ stateDir }, transportWith(sessionFile, indexSelect), { ops })
  } catch (error) {
    caught = error
  }
  expect(caught).toBeInstanceOf(AggregateError)
  const failures = (caught as AggregateError).errors
  expect(failures[0]).toMatchObject({ code: "resource-limit" })
  expect(String(failures[1])).toContain("the descriptor did not close")
  expect(closes).toBe(1)
})

test("a byte-bound refusal waits for an asynchronous destroy failure and reports both", async () => {
  const stateDir = store()
  const held = heldSource("overflow")
  let closes = 0
  const ops = opsOf({ openNoFollow: async () => handleOf({
    stream: () => held.stream,
    close: async () => { closes += 1 },
  }) })
  let settled = false
  let caught: unknown
  const read = readRestingTranscript({ stateDir }, transportWith(sessionFile, indexSelect), { ops, maxBytes: 10 })
    .catch((error: unknown) => { caught = error; settled = true })
  await held.armed
  await Promise.resolve()
  /* The byte bound is already known, but teardown has not settled: the read
     stays open and the descriptor is not closed until the destroy callback
     is released. */
  expect(settled).toBe(false)
  expect(closes).toBe(0)
  held.release(new Error("INJECTED_DESTROY_FAILURE"))
  await read
  expect(caught).toBeInstanceOf(AggregateError)
  const failures = (caught as AggregateError).errors
  expect(failures).toHaveLength(2)
  expect(failures[0]).toMatchObject({ code: "resource-limit" })
  expect(String(failures[1])).toContain("INJECTED_DESTROY_FAILURE")
  expect(closes).toBe(1)
  /* The owned observers are gone once the terminal close has settled. */
  expect(held.stream.listenerCount("error")).toBe(0)
})

test("an otherwise finished read refuses when destruction fails asynchronously", async () => {
  const stateDir = store()
  const held = heldSource("eof")
  let closes = 0
  const ops = opsOf({ openNoFollow: async () => handleOf({
    stream: () => held.stream,
    close: async () => { closes += 1 },
  }) })
  let settled = false
  let caught: unknown
  const read = readRestingTranscript({ stateDir }, transportWith(sessionFile, indexSelect), { ops })
    .catch((error: unknown) => { caught = error; settled = true })
  await held.armed
  await Promise.resolve()
  expect(settled).toBe(false)
  expect(closes).toBe(0)
  held.release(new Error("INJECTED_DESTROY_FAILURE"))
  await read
  expect(caught).not.toBeInstanceOf(AggregateError)
  expect(String(caught)).toContain("INJECTED_DESTROY_FAILURE")
  expect(closes).toBe(1)
  expect(held.stream.listenerCount("error")).toBe(0)
})

test("a byte-bound refusal, a destroy failure and a close failure all survive, closing exactly once", async () => {
  const stateDir = store()
  const held = heldSource("overflow")
  let closes = 0
  const ops = opsOf({ openNoFollow: async () => handleOf({
    stream: () => held.stream,
    close: async () => { closes += 1; throw new Error("the descriptor did not close") },
  }) })
  let caught: unknown
  const read = readRestingTranscript({ stateDir }, transportWith(sessionFile, indexSelect), { ops, maxBytes: 10 })
    .catch((error: unknown) => { caught = error })
  await held.armed
  held.release(new Error("INJECTED_DESTROY_FAILURE"))
  await read
  expect(caught).toBeInstanceOf(AggregateError)
  const failures = (caught as AggregateError).errors
  expect(failures).toHaveLength(3)
  expect(failures[0]).toMatchObject({ code: "resource-limit" })
  expect(String(failures[1])).toContain("INJECTED_DESTROY_FAILURE")
  expect(String(failures[2])).toContain("the descriptor did not close")
  expect(closes).toBe(1)
})

test("a held destroy failure and a close failure aggregate", async () => {
  const stateDir = store()
  const held = heldSource("eof")
  let closes = 0
  const ops = opsOf({ openNoFollow: async () => handleOf({
    stream: () => held.stream,
    close: async () => { closes += 1; throw new Error("the descriptor did not close") },
  }) })
  let caught: unknown
  const read = readRestingTranscript({ stateDir }, transportWith(sessionFile, indexSelect), { ops })
    .catch((error: unknown) => { caught = error })
  await held.armed
  held.release(new Error("INJECTED_DESTROY_FAILURE"))
  await read
  expect(caught).toBeInstanceOf(AggregateError)
  const failures = (caught as AggregateError).errors
  expect(failures).toHaveLength(2)
  expect(String(failures[0])).toContain("INJECTED_DESTROY_FAILURE")
  expect(String(failures[1])).toContain("the descriptor did not close")
  expect(closes).toBe(1)
})

test("a source read failure propagated to the counted stream is refused once, with its listeners released", async () => {
  const stateDir = store()
  const failure = new Error("the read failed")
  const source = new Readable({ read() { this.destroy(failure) } })
  let closes = 0
  const ops = opsOf({ openNoFollow: async () => handleOf({
    stream: () => source,
    close: async () => { closes += 1 },
  }) })
  let caught: unknown
  try {
    await readRestingTranscript({ stateDir }, transportWith(sessionFile, indexSelect), { ops })
  } catch (error) {
    caught = error
  }
  /* The source error is the read's own failure, already reported through the
     counted stream: it is not repeated as a teardown failure. */
  expect(caught).not.toBeInstanceOf(AggregateError)
  expect(caught).toMatchObject({ code: "resource-limit" })
  expect(closes).toBe(1)
  expect(source.listenerCount("error")).toBe(0)
})

describe("a read under a captured transcript grant", () => {
  const fileAt = (roots: readonly string[] | undefined, name: string): string => {
    if (roots === undefined || roots[0] === undefined) throw new Error("expected granted roots")
    return join(roots[0], name)
  }

  const grantedTransport = (select: Select): ConversationTransport => ({
    kind: "child",
    framing: "ndjson",
    probe: [{ kind: "describe" }],
    encode: () => [],
    decode: (_frame, memo) => ({ events: [], memo }),
    transcript: { file: (_stateDir, _resume, roots) => fileAt(roots, "session.jsonl"), select },
  })

  const granted = async (stateDir: string, external: string, epoch: number) => {
    const access = await captureTranscriptAccess({ stateDir, roots: [external], epoch })
    const root = access.roots[0]
    if (root?.kind !== "external") throw new Error("expected an external grant")
    return access
  }

  test("a file under a granted external root reads, at the grant's epoch", async () => {
    const stateDir = store()
    const external = store()
    writeLines(join(external, "session.jsonl"), numberLines(3))
    const access = await granted(stateDir, external, 1)
    const rows = await readRestingTranscript(
      { stateDir, transcriptAccess: access, summary: { epoch: 1 } },
      grantedTransport(indexSelect),
    )
    expect(rows.map((entry) => entry.cursor)).toEqual(["0", "1", "2"])
  })

  test("the same read keeps working when the claimed file is rebuilt against the pinned anchor", async () => {
    const stateDir = store()
    const external = store()
    writeLines(join(external, "session.jsonl"), numberLines(2))
    const access = await granted(stateDir, external, 1)
    /* The transport ignores the state directory and names the granted
       intended path; the anchor is re-verified on every read. */
    const rows = await readRestingTranscript(
      { stateDir, transcriptAccess: access, summary: { epoch: 1 } },
      grantedTransport(indexSelect),
    )
    expect(rows).toHaveLength(2)
  })

  test("a grant for another incarnation refuses before any file is read", async () => {
    const stateDir = store()
    const external = store()
    writeLines(join(external, "session.jsonl"), numberLines(2))
    const access = await granted(stateDir, external, 1)
    await expect(readRestingTranscript(
      { stateDir, transcriptAccess: access, summary: { epoch: 2 } },
      grantedTransport(indexSelect),
    )).rejects.toMatchObject({ code: "resource-limit" })
  })

  test("a poisoned resume naming a file outside the granted roots cannot escape", async () => {
    const stateDir = store()
    const external = store()
    const sentinel = join(store(), "sentinel.jsonl")
    writeLines(sentinel, [{ secret: "external sentinel" }])
    const access = await granted(stateDir, external, 1)
    const poisoned: ConversationTransport = {
      ...grantedTransport(indexSelect),
      transcript: { file: () => sentinel, select: indexSelect },
    }
    await expect(readRestingTranscript(
      { stateDir, transcriptAccess: access, summary: { epoch: 1 }, resume: { file: sentinel } },
      poisoned,
    )).rejects.toMatchObject({ code: "resource-limit" })
  })

  test("a link followed by a lexical parent segment refuses and never reads the outside file", async () => {
    const stateDir = store()
    const external = store()
    const outside = store()
    mkdirSync(join(outside, "subdir"), { recursive: true })
    writeLines(join(outside, "history.jsonl"), [{ secret: "outside sentinel" }])
    writeLines(join(external, "history.jsonl"), [{ secret: "inside sentinel" }])
    symlinkSync(join(outside, "subdir"), join(external, "link"))
    const access = await captureTranscriptAccess({ stateDir, roots: [external], epoch: 1 })
    const transport: ConversationTransport = {
      ...grantedTransport(indexSelect),
      transcript: {
        file: (_stateDir, _resume, roots) => `${roots![0]!}/link/../history.jsonl`,
        select: indexSelect,
      },
    }
    let caught: unknown
    try {
      await readRestingTranscript(
        { stateDir, transcriptAccess: access, summary: { epoch: 1 } },
        transport,
      )
    } catch (error) {
      caught = error
    }
    expect(caught).toMatchObject({ code: "resource-limit" })
    expect(String(caught)).not.toContain("outside sentinel")
    expect(readFileSync(join(outside, "history.jsonl"), "utf8")).toContain("outside sentinel")
  })

  test("an ordinary dot-dot-prefixed name is still a name, not a parent traversal", async () => {
    const stateDir = store()
    const external = store()
    writeLines(join(external, "..history.jsonl"), numberLines(2))
    const access = await captureTranscriptAccess({ stateDir, roots: [external], epoch: 1 })
    const transport: ConversationTransport = {
      ...grantedTransport(indexSelect),
      transcript: {
        file: (_stateDir, _resume, roots) => join(roots![0]!, "..history.jsonl"),
        select: indexSelect,
      },
    }
    const rows = await readRestingTranscript(
      { stateDir, transcriptAccess: access, summary: { epoch: 1 } },
      transport,
    )
    expect(rows).toHaveLength(2)
  })

  test("a missing intended directory or file is absent data, not a refusal", async () => {
    const stateDir = store()
    const external = store()
    const access = await granted(stateDir, external, 1)
    expect(await readRestingTranscript(
      { stateDir, transcriptAccess: access, summary: { epoch: 1 } },
      grantedTransport(indexSelect),
    )).toEqual([])
  })

  test("a root absent at capture appears later and then reads", async () => {
    const stateDir = store()
    const base = store()
    const access = await captureTranscriptAccess({ stateDir, roots: [join(base, "projects", "slug")], epoch: 1 })
    const root = access.roots[0]
    if (root?.kind !== "external") throw new Error("expected an external grant")
    expect(root.relative).toBe("projects/slug")
    const missing = await readRestingTranscript(
      { stateDir, transcriptAccess: access, summary: { epoch: 1 } },
      grantedTransport(indexSelect),
    )
    expect(missing).toEqual([])
    mkdirSync(join(root.anchor, "projects", "slug"), { recursive: true })
    writeLines(join(root.anchor, "projects", "slug", "session.jsonl"), numberLines(2))
    const rows = await readRestingTranscript(
      { stateDir, transcriptAccess: access, summary: { epoch: 1 } },
      grantedTransport(indexSelect),
    )
    expect(rows.map((entry) => entry.cursor)).toEqual(["0", "1"])
  })

  test("a replaced anchor refuses", async () => {
    const stateDir = store()
    const external = store()
    writeLines(join(external, "session.jsonl"), numberLines(2))
    const access = await granted(stateDir, external, 1)
    const root = access.roots[0]
    if (root?.kind !== "external") throw new Error("expected an external grant")
    const moved = `${root.anchor}-moved`
    renameSync(root.anchor, moved)
    mkdirSync(root.anchor)
    writeLines(join(root.anchor, "session.jsonl"), numberLines(2))
    await expect(readRestingTranscript(
      { stateDir, transcriptAccess: access, summary: { epoch: 1 } },
      grantedTransport(indexSelect),
    )).rejects.toMatchObject({ code: "resource-limit" })
  })

  test("a granted file swapped for a symlink refuses and its target is never read", async () => {
    const stateDir = store()
    const external = store()
    const file = join(external, "session.jsonl")
    writeLines(file, numberLines(2))
    const access = await granted(stateDir, external, 1)
    renameSync(file, `${file}.real`)
    symlinkSync(join(store(), "sentinel.jsonl"), file)
    await expect(readRestingTranscript(
      { stateDir, transcriptAccess: access, summary: { epoch: 1 } },
      grantedTransport(indexSelect),
    )).rejects.toMatchObject({ code: "resource-limit" })
  })

  test("a grant without an authoritative epoch refuses rather than bypassing the check", async () => {
    const stateDir = store()
    const external = store()
    writeLines(join(external, "session.jsonl"), numberLines(1))
    const access = await granted(stateDir, external, 1)
    await expect(readRestingTranscript(
      { stateDir, transcriptAccess: access },
      grantedTransport(indexSelect),
    )).rejects.toMatchObject({ code: "resource-limit" })
  })

  test("an anchor replaced after the open closes the handle once and refuses", async () => {
    const stateDir = store()
    const external = store()
    writeLines(join(external, "session.jsonl"), numberLines(1))
    const access = await granted(stateDir, external, 1)
    const root = access.roots[0]
    if (root?.kind !== "external") throw new Error("expected an external grant")
    const standing = lstatSync(join(root.anchor, "session.jsonl"))
    const shape = { dev: standing.dev, ino: standing.ino, size: standing.size, isFile: true }
    let closes = 0
    const ops = opsOf({
      lstat: async () => shape,
      openNoFollow: async () => {
        renameSync(root.anchor, `${root.anchor}-moved`)
        mkdirSync(root.anchor)
        return handleOf({ stat: shape, chunks: ["1\n"], close: async () => { closes += 1 } })
      },
    })
    await expect(readRestingTranscript(
      { stateDir, transcriptAccess: access, summary: { epoch: 1 } },
      grantedTransport(indexSelect),
      { ops },
    )).rejects.toMatchObject({ code: "resource-limit" })
    expect(closes).toBe(1)
  })

  test("a descendant directory swapped for a symlink after the open closes the handle once and refuses", async () => {
    const stateDir = store()
    const external = store()
    mkdirSync(join(external, "sub"))
    writeLines(join(external, "sub", "session.jsonl"), numberLines(1))
    const access = await granted(stateDir, external, 1)
    const root = access.roots[0]
    if (root?.kind !== "external") throw new Error("expected an external grant")
    const standing = lstatSync(join(root.anchor, "sub", "session.jsonl"))
    const shape = { dev: standing.dev, ino: standing.ino, size: standing.size, isFile: true }
    const elsewhere = store()
    let closes = 0
    const transport: ConversationTransport = {
      ...grantedTransport(indexSelect),
      transcript: {
        file: (_stateDir, _resume, roots) => join(roots![0]!, "sub", "session.jsonl"),
        select: indexSelect,
      },
    }
    const ops = opsOf({
      lstat: async () => shape,
      openNoFollow: async () => {
        renameSync(join(root.anchor, "sub"), join(root.anchor, "sub-moved"))
        symlinkSync(elsewhere, join(root.anchor, "sub"))
        return handleOf({ stat: shape, chunks: ["1\n"], close: async () => { closes += 1 } })
      },
    })
    await expect(readRestingTranscript(
      { stateDir, transcriptAccess: access, summary: { epoch: 1 } },
      transport,
      { ops },
    )).rejects.toMatchObject({ code: "resource-limit" })
    expect(closes).toBe(1)
  })

  test("a granted file that vanishes after the open closes the handle once and refuses", async () => {
    const stateDir = store()
    const external = store()
    writeLines(join(external, "session.jsonl"), numberLines(1))
    const access = await granted(stateDir, external, 1)
    const root = access.roots[0]
    if (root?.kind !== "external") throw new Error("expected an external grant")
    const canonical = join(root.anchor, "session.jsonl")
    const standing = lstatSync(canonical)
    const shape = { dev: standing.dev, ino: standing.ino, size: standing.size, isFile: true }
    let closes = 0
    const ops = opsOf({
      lstat: async () => shape,
      openNoFollow: async () => {
        rmSync(canonical)
        return handleOf({ stat: shape, chunks: [], close: async () => { closes += 1 } })
      },
    })
    await expect(readRestingTranscript(
      { stateDir, transcriptAccess: access, summary: { epoch: 1 } },
      grantedTransport(indexSelect),
      { ops },
    )).rejects.toThrow(/changed while it was being opened/)
    expect(closes).toBe(1)
  })

  test("a post-open revalidation failure and a close failure both survive, closing once", async () => {
    const stateDir = store()
    const external = store()
    writeLines(join(external, "session.jsonl"), numberLines(1))
    const access = await granted(stateDir, external, 1)
    const root = access.roots[0]
    if (root?.kind !== "external") throw new Error("expected an external grant")
    const standing = lstatSync(join(root.anchor, "session.jsonl"))
    const shape = { dev: standing.dev, ino: standing.ino, size: standing.size, isFile: true }
    let closes = 0
    const ops = opsOf({
      lstat: async () => shape,
      openNoFollow: async () => {
        renameSync(root.anchor, `${root.anchor}-moved`)
        mkdirSync(root.anchor)
        return handleOf({
          stat: shape,
          chunks: ["1\n"],
          close: async () => { closes += 1; throw new Error("the descriptor did not close") },
        })
      },
    })
    let caught: unknown
    try {
      await readRestingTranscript(
        { stateDir, transcriptAccess: access, summary: { epoch: 1 } },
        grantedTransport(indexSelect),
        { ops },
      )
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(AggregateError)
    const failures = (caught as AggregateError).errors
    expect(failures[0]).toMatchObject({ code: "resource-limit" })
    expect(String(failures[1])).toContain("the descriptor did not close")
    expect(closes).toBe(1)
  })

  test("a callback with no grant is handed two arguments exactly as before", async () => {
    const stateDir = store()
    writeLines(sessionFile(stateDir), [0])
    const seen: (readonly string[] | undefined)[] = []
    const transport: ConversationTransport = {
      ...transportWith(sessionFile, indexSelect),
      transcript: {
        file: (directory, _resume, roots) => { seen.push(roots); return sessionFile(directory) },
        select: indexSelect,
      },
    }
    const rows = await readRestingTranscript({ stateDir }, transport)
    expect(rows).toHaveLength(1)
    expect(seen).toEqual([undefined])
  })
})

/* ————— the same reader under an owned live read's signal ————— */

const transport = fakeAgentTransport()

const statOf = (): TranscriptFileStat => ({ dev: 1, ino: 2, size: 16, isFile: true })

const lineOf = (n: number): string => `${JSON.stringify({ n, who: "user", parts: [{ kind: "text", text: `said ${String(n)}` }] })}\n`


const abortListeners = (signal: AbortSignal): number => getEventListeners(signal, "abort").length

const heldOpenSource = () => {
  let release: (error?: Error) => void = () => {}
  const armed = Promise.withResolvers<void>()
  const stream = new Readable({
    autoDestroy: false,
    read() {},
    destroy(_error, done) {
      release = (error) => { done(error) }
      armed.resolve()
    },
  })
  return { stream, armed: armed.promise, release: (error?: Error) => release(error) }
}

/** A raw source whose terminal close waits on `release()`: `destroyed` is
 *  observable long before `closed`, so a reader that treated the two as one
 *  would settle early. */
const deferredSource = () => {
  let release!: () => void
  const gate = new Promise<void>((resolve) => { release = resolve })
  const stream = new Readable({
    read() {},
    destroy(error, callback) {
      void gate.then(() => callback(error ?? null))
    },
  })
  let closes = 0
  stream.on("close", () => { closes += 1 })
  return { stream, release, closes: () => closes }
}

const opsFor = (
  stream: Readable,
  close: () => Promise<void>,
  onOpen?: () => void,
): TranscriptFileOps => ({
  lstat: async () => statOf(),
  realpath: async (path) => path,
  openNoFollow: async (): Promise<TranscriptFileHandle> => {
    onOpen?.()
    return { stat: async () => statOf(), stream: () => stream, close }
  },
})

test("a standalone read still reads every line with no signal at all", async () => {
  const stream = new Readable({ read() {} })
  const ops = opsFor(stream, async () => {})
  stream.push(lineOf(1))
  stream.push(lineOf(2))
  stream.push(null)
  const rows = await readRestingTranscript({ stateDir: "/s" }, transport, { ops })
  expect(rows.map((row) => row.cursor)).toEqual(["1", "2"])
})

test("an already-aborted signal refuses before any filesystem work", async () => {
  const controller = new AbortController()
  controller.abort()
  let opened = 0
  const ops = opsFor(new Readable({ read() {} }), async () => {}, () => { opened += 1 })
  await expect(readRestingTranscript({ stateDir: "/s" }, transport, { ops, signal: controller.signal }))
    .rejects.toBeInstanceOf(TranscriptReadCancelled)
  expect(opened).toBe(0)
})

test("an abort between the open and the read still closes the descriptor exactly once", async () => {
  const controller = new AbortController()
  let closes = 0
  const ops = opsFor(new Readable({ read() {} }), async () => { closes += 1 }, () => controller.abort())
  await expect(readRestingTranscript({ stateDir: "/s" }, transport, { ops, signal: controller.signal }))
    .rejects.toBeInstanceOf(TranscriptReadCancelled)
  expect(closes).toBe(1)
})

test("a cancellation destroys and joins its streams, closes the descriptor once, and removes its listener", async () => {
  const controller = new AbortController()
  let closes = 0
  const source = deferredSource()
  const ops = opsFor(source.stream, async () => { closes += 1 })
  source.stream.push(lineOf(1))
  const reading = readRestingTranscript({ stateDir: "/s" }, transport, { ops, signal: controller.signal })
  await until(() => (abortListeners(controller.signal) === 1 ? true : undefined), "the abort listener")
  controller.abort()
  await until(() => (source.stream.destroyed ? true : undefined), "the destruction of the raw stream")
  let settled = false
  void reading.then(() => { settled = true }, () => { settled = true })
  await new Promise((resolve) => setTimeout(resolve, 5))
  expect(settled).toBe(false)
  source.release()
  await expect(reading).rejects.toBeInstanceOf(TranscriptReadCancelled)
  expect(closes).toBe(1)
  expect(source.closes()).toBe(1)
  expect(abortListeners(controller.signal)).toBe(0)
})

test("a cancellation keeps its precedence with a descriptor that fails to close after it", async () => {
  const controller = new AbortController()
  const stream = new Readable({ read() {} })
  const ops = opsFor(stream, async () => { throw new Error("the descriptor would not close") })
  stream.push(lineOf(1))
  const reading = readRestingTranscript({ stateDir: "/s" }, transport, { ops, signal: controller.signal })
  await until(() => (abortListeners(controller.signal) === 1 ? true : undefined), "the abort listener")
  controller.abort()
  await expect(reading).rejects.toBeInstanceOf(AggregateError)
})

test("the caller's checkpoint runs at every boundary and a post-select abort is refused", async () => {
  const controller = new AbortController()
  let closes = 0
  let checkpoints = 0
  let selected = 0
  const checkpoint = () => { checkpoints += 1 }
  const aborting = {
    ...transport,
    transcript: {
      file: transport.transcript!.file,
      select: (lines: readonly unknown[], page: { readonly cursor?: string; readonly limit: number }) => {
        selected += 1
        controller.abort()
        return transport.transcript!.select(lines, page)
      },
    },
  }
  const stream = new Readable({ read() {} })
  const ops = opsFor(stream, async () => { closes += 1 })
  stream.push(lineOf(1))
  stream.push(null)
  await expect(readRestingTranscript({ stateDir: "/s" }, aborting, { ops, signal: controller.signal, checkpoint }))
    .rejects.toBeInstanceOf(TranscriptReadCancelled)
  expect(selected).toBe(1)
  expect(closes).toBe(1)
  expect(checkpoints).toBeGreaterThanOrEqual(2)
  expect(abortListeners(controller.signal)).toBe(0)
})

test("a cancellation held through an asynchronous destroy keeps cancellation primary, closing once", async () => {
  const stateDir = store()
  const controller = new AbortController()
  const held = heldOpenSource()
  let streamCloses = 0
  held.stream.on("close", () => { streamCloses += 1 })
  let fdCloses = 0
  const ops = opsOf({ openNoFollow: async () => handleOf({
    stream: () => held.stream,
    close: async () => { fdCloses += 1 },
  }) })
  let settled = false
  let caught: unknown
  const reading = readRestingTranscript({ stateDir }, transportWith(sessionFile, indexSelect), { ops, signal: controller.signal })
    .catch((error: unknown) => { caught = error; settled = true })
  await until(() => (abortListeners(controller.signal) === 1 ? true : undefined), "the abort listener")
  controller.abort()
  await held.armed
  expect(settled).toBe(false)
  expect(streamCloses).toBe(0)
  expect(fdCloses).toBe(0)
  expect(held.stream.destroyed).toBe(true)
  held.release(new Error("INJECTED_DESTROY_FAILURE"))
  await reading
  expect(caught).toBeInstanceOf(AggregateError)
  const failures = (caught as AggregateError).errors
  expect(failures).toHaveLength(2)
  expect(failures[0]).toBeInstanceOf(TranscriptReadCancelled)
  expect(String(failures[1])).toContain("INJECTED_DESTROY_FAILURE")
  expect(streamCloses).toBe(1)
  expect(fdCloses).toBe(1)
  expect(abortListeners(controller.signal)).toBe(0)
  expect(held.stream.listenerCount("error")).toBe(0)
})

test("a cancellation, an asynchronous destroy failure and a close failure all survive in order, closing once", async () => {
  const stateDir = store()
  const controller = new AbortController()
  const held = heldOpenSource()
  const journal: string[] = []
  held.stream.on("close", () => { journal.push("stream-close") })
  let fdCloses = 0
  const ops = opsOf({ openNoFollow: async () => handleOf({
    stream: () => held.stream,
    close: async () => { fdCloses += 1; journal.push("fd-close"); throw new Error("the descriptor would not close") },
  }) })
  let caught: unknown
  const reading = readRestingTranscript({ stateDir }, transportWith(sessionFile, indexSelect), { ops, signal: controller.signal })
    .catch((error: unknown) => { caught = error })
  await until(() => (abortListeners(controller.signal) === 1 ? true : undefined), "the abort listener")
  controller.abort()
  await held.armed
  expect(journal).toEqual([])
  expect(fdCloses).toBe(0)
  held.release(new Error("INJECTED_DESTROY_FAILURE"))
  await reading
  expect(caught).toBeInstanceOf(AggregateError)
  const failures = (caught as AggregateError).errors
  expect(failures).toHaveLength(3)
  expect(failures[0]).toBeInstanceOf(TranscriptReadCancelled)
  expect(String(failures[1])).toContain("INJECTED_DESTROY_FAILURE")
  expect(String(failures[2])).toContain("the descriptor would not close")
  expect(journal).toEqual(["stream-close", "fd-close"])
  expect(fdCloses).toBe(1)
  expect(abortListeners(controller.signal)).toBe(0)
  expect(held.stream.listenerCount("error")).toBe(0)
})

test("an absolute clock past the deadline refuses at the page boundary with no next page selected", async () => {
  const controller = new AbortController()
  const deadline = 100
  let clockNow = 0
  let selected = 0
  let closes = 0
  const checkpoint = () => { if (clockNow >= deadline) controller.abort() }
  const paging = (lines: readonly unknown[], page: { readonly cursor?: string; readonly limit: number }) => {
    selected += 1
    clockNow = deadline + 1
    return { items: [row("one", "a")], next: "a" }
  }
  const stream = new Readable({ read() {} })
  stream.push(lineOf(1))
  stream.push(null)
  const ops = opsFor(stream, async () => { closes += 1 })
  await expect(readRestingTranscript({ stateDir: "/s" }, transportWith(sessionFile, paging), { ops, signal: controller.signal, checkpoint }))
    .rejects.toBeInstanceOf(TranscriptReadCancelled)
  expect(selected).toBe(1)
  expect(closes).toBe(1)
  expect(abortListeners(controller.signal)).toBe(0)
})
