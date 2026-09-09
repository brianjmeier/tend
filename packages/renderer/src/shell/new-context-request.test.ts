import { describe, expect, test } from "bun:test"

import {
  beginNewContext,
  EMPTY_NEW_CONTEXT_RECORD,
  NEW_CONTEXT_CAPACITY,
  NEW_CONTEXT_STORE_KEY,
  readNewContextRecord,
  unresolvedNewContextAttempts,
  writeNewContextRecord,
  type NewContextRecord,
} from "./new-context-request"

const attempt = (index: number) => ({ requestId: `pending-${index}`, directory: `/tmp/template-${index}`, at: `2026-09-09T12:0${index % 10}:00.000Z` })

/** A storage over a map, with a way to refuse writes the way a full quota does. */
const memoryStorage = (refuse = false): Storage => {
  const held = new Map<string, string>()
  return {
    get length() { return held.size },
    clear: () => held.clear(),
    getItem: (key) => held.get(key) ?? null,
    key: (index) => [...held.keys()][index] ?? null,
    removeItem: (key) => { held.delete(key) },
    setItem: (key, value) => {
      if (refuse) throw new DOMException("The quota has been exceeded.", "QuotaExceededError")
      held.set(key, value)
    },
  }
}

describe("the new-context record", () => {
  test("without a browser, a request cannot be recorded", async () => {
    // UI suites share a window; prove the absent-storage case in a fresh process.
    const source = `import { writeNewContextRecord, EMPTY_NEW_CONTEXT_RECORD } from ${JSON.stringify(new URL("./new-context-request.ts", import.meta.url).pathname)};
      console.log(typeof window, writeNewContextRecord(EMPTY_NEW_CONTEXT_RECORD, undefined));`
    const child = Bun.spawn([process.execPath, "-e", source], { stdout: "pipe", stderr: "pipe" })
    const [stdout, stderr, exit] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
    expect(exit).toBe(0)
    expect(stderr).toBe("")
    expect(stdout.trim()).toBe("undefined false")
  })

  /* Review (#78): ten admissions once trimmed the record to eight and the
     first request was gone — an unresolved request must never be evicted
     to admit another; the record refuses at capacity instead. */
  test("never evicts an unresolved attempt: at capacity a new one is refused and every earlier id stands", () => {
    let record: NewContextRecord = EMPTY_NEW_CONTEXT_RECORD
    const refused: number[] = []
    for (let index = 0; index < NEW_CONTEXT_CAPACITY + 2; index += 1) {
      const admission = beginNewContext(record, attempt(index))
      if (admission.kind === "admitted") record = admission.record
      else refused.push(admission.unresolved)
    }
    const ids = unresolvedNewContextAttempts(record).map((entry) => entry.requestId)
    expect(ids).toHaveLength(NEW_CONTEXT_CAPACITY)
    expect(ids).toContain("pending-0")
    expect(ids[0]).toBe("pending-0")
    expect(record.pending?.requestId).toBe(`pending-${NEW_CONTEXT_CAPACITY - 1}`)
    expect(refused).toEqual([NEW_CONTEXT_CAPACITY, NEW_CONTEXT_CAPACITY])
  })

  test("a read never trims what is on record, whatever its length", () => {
    const storage = memoryStorage()
    const earlier = Array.from({ length: NEW_CONTEXT_CAPACITY + 3 }, (_, index) => attempt(index))
    storage.setItem(NEW_CONTEXT_STORE_KEY, JSON.stringify({ pending: attempt(99), earlier }))
    const record = readNewContextRecord(storage)
    expect(record.earlier).toHaveLength(NEW_CONTEXT_CAPACITY + 3)
    expect(record.pending?.requestId).toBe("pending-99")
    /* And such a record admits nothing new until one is settled. */
    expect(beginNewContext(record, attempt(100))).toEqual({ kind: "at-capacity", unresolved: NEW_CONTEXT_CAPACITY + 4 })
  })

  /* Review (#78): a write the storage refused used to be swallowed, and the
     request went out with an id only the page held. The write says so. */
  test("a write the storage refuses answers false, and the record it held stays as it was", () => {
    const storage = memoryStorage()
    const first = beginNewContext(EMPTY_NEW_CONTEXT_RECORD, attempt(0))
    if (first.kind !== "admitted") throw new Error("unreachable")
    expect(writeNewContextRecord(first.record, storage)).toBe(true)
    const refusing = memoryStorage(true)
    expect(writeNewContextRecord(first.record, refusing)).toBe(false)
    expect(readNewContextRecord(refusing)).toEqual(EMPTY_NEW_CONTEXT_RECORD)
    expect(readNewContextRecord(storage).pending?.requestId).toBe("pending-0")
  })
})
