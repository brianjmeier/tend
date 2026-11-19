import { describe, expect, test } from "bun:test"

import type { Files } from "../../../../packages/world/src/index"
import { FAKE_START, manualClock, memFiles } from "../../../../packages/world/src/fake"
import { PAGE, rowLine, transcript, type TurnRow } from "./transcript"

const PATH = "/tend/turns/t-builder/rows.ndjson"
const AT = new Date(FAKE_START).toISOString()
const WHOLE = { kind: "whole" } as const

const counted = (files: Files) => {
  const reads: { readonly path: string; readonly bytes: number }[] = []
  const counting: Files = {
    ...files,
    read: async (path) => {
      const bytes = await files.read(path)
      reads.push({ path, bytes: bytes.length })
      return bytes
    },
  }
  return { files: counting, reads }
}

const seeded = async (count: number) => {
  const files = memFiles()
  const lines = Array.from({ length: count }, (_, n) => rowLine(AT, { kind: "agent", words: `row ${n}`, ended: WHOLE })).join("")
  await files.writePrivate(PATH, new TextEncoder().encode(lines))
  return files
}

describe("a transcript", () => {
  test("pages 5,000 rows newest first, reading the file once and handing back the same rows on a second read", async () => {
    const { files, reads } = counted(await seeded(5000))
    const kept = transcript(files, manualClock(FAKE_START), PATH)
    const newest = await kept.page(null)
    expect(newest.rows.map((row) => row.n)).toEqual(Array.from({ length: PAGE }, (_, at) => 5000 - PAGE + at))
    expect(newest.newer).toBeNull()
    if (newest.older === null) throw new Error("the newest page names no older one")
    const older = await kept.page(newest.older)
    expect(older.rows.map((row) => row.n)).toEqual(Array.from({ length: PAGE }, (_, at) => 5000 - 2 * PAGE + at))
    expect(older.newer).toEqual({ kind: "after", row: 5000 - PAGE - 1 })
    if (older.newer === null) throw new Error("an older page names no newer one")
    const again = await kept.page(older.newer)
    expect(again.rows.every((row, at) => row === newest.rows[at])).toBe(true)
    expect(reads.length).toBe(1)
  })

  test("the oldest page says so", async () => {
    const kept = transcript(await seeded(PAGE + 3), manualClock(FAKE_START), PATH)
    expect((await kept.page({ kind: "before", row: 3 })).older).toBeNull()
    expect((await kept.page({ kind: "before", row: 3 })).rows.map((row) => row.n)).toEqual([0, 1, 2])
  })

  test("rows appended show on the next page, and land in the file after what it held", async () => {
    const files = await seeded(2)
    const kept = transcript(files, manualClock(FAKE_START), PATH)
    await kept.append([{ kind: "person", words: "hello", id: null }])
    expect((await kept.page(null)).rows.map((row) => row.row)).toEqual([
      { kind: "agent", words: "row 0", ended: WHOLE },
      { kind: "agent", words: "row 1", ended: WHOLE },
      { kind: "person", words: "hello", id: null },
    ])
    const fresh = transcript(files, manualClock(FAKE_START), PATH)
    expect((await fresh.page(null)).rows.length).toBe(3)
  })

  test("appending hands back the rows it kept, numbered after what the file held", async () => {
    const kept = transcript(await seeded(2), manualClock(FAKE_START), PATH)
    expect(await kept.append([{ kind: "person", words: "hello", id: null }, { kind: "note", words: "Stopped.", detail: null }])).toEqual([
      { n: 2, at: AT, row: { kind: "person", words: "hello", id: null } },
      { n: 3, at: AT, row: { kind: "note", words: "Stopped.", detail: null } },
    ])
  })

  test("a row kept in an older shape reads as a note saying so, and a failed tool row reads back with its arguments, output and why", async () => {
    const files = memFiles()
    const before = `{"at":"${AT}","row":{"kind":"tool","tool":"command","outcome":"done"}}\n`
    await files.writePrivate(PATH, new TextEncoder().encode(before))
    const kept = transcript(files, manualClock(FAKE_START), PATH)
    const failed: TurnRow = { kind: "tool", tool: "command", input: { kind: "said", input: { command: "false" } }, output: "", outcome: { kind: "failed", why: "Exit code 1" }, cut: WHOLE }
    await kept.append([failed])
    const rows = (await transcript(files, manualClock(FAKE_START), PATH).page(null)).rows.map((row) => row.row)
    expect(rows[0]).toMatchObject({ kind: "note", words: "This row could not be read." })
    expect(rows[1]).toEqual(failed)
  })

  test("a row that does not read is a note saying so, and the rest still read", async () => {
    const files = memFiles()
    await files.writePrivate(PATH, new TextEncoder().encode(`not json\n${rowLine(AT, { kind: "agent", words: "fine", ended: WHOLE })}`))
    const rows = (await transcript(files, manualClock(FAKE_START), PATH).page(null)).rows.map((row) => row.row)
    expect(rows[0]).toMatchObject({ kind: "note", words: "This row could not be read." })
    expect(rows[1]).toEqual({ kind: "agent", words: "fine", ended: WHOLE })
  })

  test("person lines are the person's words whole, each with the agent message it answered, never mail or a tool", async () => {
    const kept = transcript(memFiles(), manualClock(FAKE_START), PATH)
    const long = "word ".repeat(5000)
    const rows: TurnRow[] = [
      { kind: "person", words: "first", id: null },
      { kind: "agent", words: "one", ended: WHOLE },
      { kind: "thinking", words: "hm", cut: WHOLE },
      { kind: "tool", tool: "shelf.put", input: { kind: "unsaid" }, output: "", outcome: { kind: "done" }, cut: WHOLE },
      { kind: "agent", words: "two", ended: WHOLE },
      { kind: "mail", from: { kind: "tend" }, words: "a notice" },
      { kind: "person", words: long, id: null },
      { kind: "person", words: "third", id: null },
    ]
    await kept.append(rows)
    expect(await kept.personLines()).toEqual([
      { line: "first", answered: null, at: AT },
      { line: long, answered: "two", at: AT },
      { line: "third", answered: null, at: AT },
    ])
  })
})
