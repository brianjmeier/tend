import { describe, expect, test } from "bun:test"

import {
  beginNewStation,
  EMPTY_NEW_STATION_RECORD,
  NEW_STATION_CAPACITY,
  NEW_STATION_STORE_KEY,
  readNewStationRecord,
  unresolvedNewStationAttempts,
  writeNewStationRecord,
  type NewStationRecord,
} from "./new-station-request"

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

describe("the new-station record", () => {
  test("without a browser, a request cannot be recorded", async () => {
    // UI suites share a window; prove the absent-storage case in a fresh process.
    const source = `import { writeNewStationRecord, EMPTY_NEW_STATION_RECORD } from ${JSON.stringify(new URL("./new-station-request.ts", import.meta.url).pathname)};
      console.log(typeof window, writeNewStationRecord(EMPTY_NEW_STATION_RECORD, undefined));`
    const child = Bun.spawn([process.execPath, "-e", source], { stdout: "pipe", stderr: "pipe", env: { ...process.env, FORCE_COLOR: "0", NO_COLOR: "1" } })
    const [stdout, stderr, exit] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
    expect(exit).toBe(0)
    expect(stderr).toBe("")
    expect(stdout.trim()).toBe("undefined false")
  })

  /* Review (#78): ten admissions once trimmed the record to eight and the
     first request was gone — an unresolved request must never be evicted
     to admit another; the record refuses at capacity instead. */
  test("never evicts an unresolved attempt: at capacity a new one is refused and every earlier id stands", () => {
    let record: NewStationRecord = EMPTY_NEW_STATION_RECORD
    const refused: number[] = []
    for (let index = 0; index < NEW_STATION_CAPACITY + 2; index += 1) {
      const admission = beginNewStation(record, attempt(index))
      if (admission.kind === "admitted") record = admission.record
      else refused.push(admission.unresolved)
    }
    const ids = unresolvedNewStationAttempts(record).map((entry) => entry.requestId)
    expect(ids).toHaveLength(NEW_STATION_CAPACITY)
    expect(ids).toContain("pending-0")
    expect(ids[0]).toBe("pending-0")
    expect(record.pending?.requestId).toBe(`pending-${NEW_STATION_CAPACITY - 1}`)
    expect(refused).toEqual([NEW_STATION_CAPACITY, NEW_STATION_CAPACITY])
  })

  test("a read never trims what is on record, whatever its length", () => {
    const storage = memoryStorage()
    const earlier = Array.from({ length: NEW_STATION_CAPACITY + 3 }, (_, index) => attempt(index))
    storage.setItem(NEW_STATION_STORE_KEY, JSON.stringify({ pending: attempt(99), earlier }))
    const record = readNewStationRecord(storage)
    expect(record.earlier).toHaveLength(NEW_STATION_CAPACITY + 3)
    expect(record.pending?.requestId).toBe("pending-99")
    /* And such a record admits nothing new until one is settled. */
    expect(beginNewStation(record, attempt(100))).toEqual({ kind: "at-capacity", unresolved: NEW_STATION_CAPACITY + 4 })
  })

  test("an attempt recorded before the station rename is read, and the next write moves it under the new key", () => {
    const storage = memoryStorage()
    storage.setItem("tend.new-context", JSON.stringify({ pending: attempt(1), earlier: [] }))
    const record = readNewStationRecord(storage)
    expect(record.pending?.requestId).toBe("pending-1")
    expect(writeNewStationRecord(record, storage)).toBe(true)
    expect(storage.getItem("tend.new-context")).toBeNull()
    expect(readNewStationRecord(storage)).toEqual(record)
  })

  /* Review (#78): a write the storage refused used to be swallowed, and the
     request went out with an id only the page held. The write says so. */
  test("a write the storage refuses answers false, and the record it held stays as it was", () => {
    const storage = memoryStorage()
    const first = beginNewStation(EMPTY_NEW_STATION_RECORD, attempt(0))
    if (first.kind !== "admitted") throw new Error("unreachable")
    expect(writeNewStationRecord(first.record, storage)).toBe(true)
    const refusing = memoryStorage(true)
    expect(writeNewStationRecord(first.record, refusing)).toBe(false)
    expect(readNewStationRecord(refusing)).toEqual(EMPTY_NEW_STATION_RECORD)
    expect(readNewStationRecord(storage).pending?.requestId).toBe("pending-0")
  })
})
