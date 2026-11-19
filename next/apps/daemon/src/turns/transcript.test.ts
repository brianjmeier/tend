import { describe, expect, test } from "bun:test"

import type { Files } from "../../../../packages/world/src/index"
import { FAKE_START, manualClock, memFiles } from "../../../../packages/world/src/fake"
import { SEGMENT_BYTES } from "../../../../packages/protocol/src/index"
import { KEPT_BYTES, WHOLE_BYTES, kept } from "./caps"
import { PAGE, rowLine, transcript, type Kept, type Transcript, type TurnRow, WHOLES_BYTES } from "./transcript"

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
    const kept = transcript(files, manualClock(FAKE_START), PATH, WHOLES_BYTES)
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
    const kept = transcript(await seeded(PAGE + 3), manualClock(FAKE_START), PATH, WHOLES_BYTES)
    expect((await kept.page({ kind: "before", row: 3 })).older).toBeNull()
    expect((await kept.page({ kind: "before", row: 3 })).rows.map((row) => row.n)).toEqual([0, 1, 2])
  })

  test("rows appended show on the next page, and land in the file after what it held", async () => {
    const files = await seeded(2)
    const kept = transcript(files, manualClock(FAKE_START), PATH, WHOLES_BYTES)
    await kept.append([{ kind: "person", words: "hello", id: null, files: [] }])
    expect((await kept.page(null)).rows.map((row) => row.row)).toEqual([
      { kind: "agent", words: "row 0", ended: WHOLE },
      { kind: "agent", words: "row 1", ended: WHOLE },
      { kind: "person", words: "hello", id: null, files: [] },
    ])
    const fresh = transcript(files, manualClock(FAKE_START), PATH, WHOLES_BYTES)
    expect((await fresh.page(null)).rows.length).toBe(3)
  })

  test("appending hands back the rows it kept, numbered after what the file held", async () => {
    const kept = transcript(await seeded(2), manualClock(FAKE_START), PATH, WHOLES_BYTES)
    expect(await kept.append([{ kind: "person", words: "hello", id: null, files: [] }, { kind: "note", words: "Stopped.", detail: null }])).toEqual([
      { n: 2, at: AT, row: { kind: "person", words: "hello", id: null, files: [] } },
      { n: 3, at: AT, row: { kind: "note", words: "Stopped.", detail: null } },
    ])
  })

  test("a row kept in an older shape reads as a note saying so, and a failed tool row reads back with its arguments, output and why", async () => {
    const files = memFiles()
    const before = `{"at":"${AT}","row":{"kind":"tool","tool":"command","outcome":"done"}}\n`
    await files.writePrivate(PATH, new TextEncoder().encode(before))
    const kept = transcript(files, manualClock(FAKE_START), PATH, WHOLES_BYTES)
    const failed: TurnRow = { kind: "tool", tool: "command", input: { kind: "said", input: { command: "false" } }, output: "", outcome: { kind: "failed", why: "Exit code 1" }, cut: WHOLE }
    await kept.append([failed])
    const rows = (await transcript(files, manualClock(FAKE_START), PATH, WHOLES_BYTES).page(null)).rows.map((row) => row.row)
    expect(rows[0]).toMatchObject({ kind: "note", words: "This row could not be read." })
    expect(rows[1]).toEqual(failed)
  })

  test("a row that does not read is a note saying so, and the rest still read", async () => {
    const files = memFiles()
    await files.writePrivate(PATH, new TextEncoder().encode(`not json\n${rowLine(AT, { kind: "agent", words: "fine", ended: WHOLE })}`))
    const rows = (await transcript(files, manualClock(FAKE_START), PATH, WHOLES_BYTES).page(null)).rows.map((row) => row.row)
    expect(rows[0]).toMatchObject({ kind: "note", words: "This row could not be read." })
    expect(rows[1]).toEqual({ kind: "agent", words: "fine", ended: WHOLE })
  })

  test("person lines are the person's words whole, each with the agent message it answered, never mail or a tool", async () => {
    const kept = transcript(memFiles(), manualClock(FAKE_START), PATH, WHOLES_BYTES)
    const long = "word ".repeat(5000)
    const rows: TurnRow[] = [
      { kind: "person", words: "first", id: null, files: [] },
      { kind: "agent", words: "one", ended: WHOLE },
      { kind: "thinking", words: "hm", cut: WHOLE },
      { kind: "tool", tool: "shelf.put", input: { kind: "unsaid" }, output: "", outcome: { kind: "done" }, cut: WHOLE },
      { kind: "agent", words: "two", ended: WHOLE },
      { kind: "mail", from: { kind: "tend" }, words: "a notice" },
      { kind: "person", words: long, id: null, files: [] },
      { kind: "person", words: "third", id: null, files: [] },
    ]
    await kept.append(rows)
    expect(await kept.personLines()).toEqual([
      { line: "first", answered: null, at: AT },
      { line: long, answered: "two", at: AT },
      { line: "third", answered: null, at: AT },
    ])
  })
})

describe("the whole of a text a row cut", () => {
  const cutTool = (whole: string): Kept => {
    const made = kept(whole)
    return { row: { kind: "tool", tool: "read", input: { kind: "unsaid" }, output: made.text, outcome: { kind: "done" }, cut: made.cut }, wholes: made.whole === null ? [] : [{ part: "output", text: made.whole }] }
  }

  const readAll = async (kept: Transcript, n: number): Promise<{ readonly text: string; readonly segments: number }> => {
    let text = ""
    let from: number | null = 0
    let segments = 0
    while (from !== null) {
      const read = await kept.whole(n, "output", from)
      if (read.kind === "refused") throw new Error(read.why)
      text += read.segment.text
      from = read.segment.next
      segments += 1
    }
    return { text, segments }
  }

  test("is kept beside the conversation's rows and read back in segments of at most 64 KiB to the last byte", async () => {
    const files = memFiles()
    const kept = transcript(files, manualClock(FAKE_START), PATH, WHOLES_BYTES)
    const whole = Array.from({ length: 30_000 }, (_, n) => `line ${n}`).join("\n")
    const [row] = await kept.keep([{ row: { kind: "person", words: "read it", id: null, files: [] }, wholes: [] }, cutTool(whole)]).then((made) => made.slice(1))
    const read = await readAll(kept, row!.n)
    expect([read.text === whole, read.segments, (await files.list("/tend/turns/t-builder/whole")).length]).toEqual([true, Math.ceil(new TextEncoder().encode(whole).length / SEGMENT_BYTES), 1])
  })

  test("a segment never splits a character on its edge, and the next starts where it stopped", async () => {
    const kept = transcript(memFiles(), manualClock(FAKE_START), PATH, WHOLES_BYTES)
    const whole = `${"a".repeat(SEGMENT_BYTES - 1)}é${"b".repeat(KEPT_BYTES)}`
    const [row] = await kept.keep([cutTool(whole)])
    const first = await kept.whole(row!.n, "output", 0)
    expect(first.kind === "read" ? [first.segment.text, first.segment.next] : first).toEqual(["a".repeat(SEGMENT_BYTES - 1), SEGMENT_BYTES - 1])
    expect((await readAll(kept, row!.n)).text).toBe(whole)
    expect(await kept.whole(row!.n, "output", SEGMENT_BYTES)).toEqual({ kind: "refused", why: `byte ${SEGMENT_BYTES} is not where a character of row 0's output starts` })
  })

  test("a row that was not cut, a text it does not have, and a row that is not there are refused in words", async () => {
    const kept = transcript(memFiles(), manualClock(FAKE_START), PATH, WHOLES_BYTES)
    await kept.keep([cutTool("short"), cutTool("x".repeat(KEPT_BYTES + 1))])
    expect([await kept.whole(0, "output", 0), await kept.whole(1, "words", 0), await kept.whole(9, "output", 0)]).toEqual([
      { kind: "refused", why: "row 0 has no output that was cut, so there is nothing more to read" },
      { kind: "refused", why: "row 1 has no words that was cut, so there is nothing more to read" },
      { kind: "refused", why: "this conversation has no row 9" },
    ])
  })

  test("past what one conversation keeps of whole texts the oldest are let go, never the one just kept, and their reads say so", async () => {
    const files = memFiles()
    const one = "w".repeat(KEPT_BYTES + 1)
    const room = 3 * new TextEncoder().encode(one).length
    const kept = transcript(files, manualClock(FAKE_START), PATH, room)
    for (const _ of [0, 1, 2, 3, 4]) await kept.keep([cutTool(one)])
    const reads = await Promise.all([0, 1, 2, 3, 4].map((n) => kept.whole(n, "output", 0)))
    expect(reads.map((read) => read.kind)).toEqual(["refused", "refused", "read", "read", "read"])
    expect(reads[0]).toEqual({ kind: "refused", why: "the whole of row 0's output is no longer kept: Tend lets the oldest go when a conversation holds more than it keeps of them, and all of them when it is started over" })
    const reopened = transcript(files, manualClock(FAKE_START), PATH, room)
    await reopened.keep([cutTool(one)])
    expect((await Promise.all([2, 3, 4, 5].map((n) => reopened.whole(n, "output", 0)))).map((read) => read.kind)).toEqual(["refused", "read", "read", "read"])
    const tight = transcript(memFiles(), manualClock(FAKE_START), PATH, 1)
    await tight.keep([cutTool(one)])
    await tight.keep([cutTool(one)])
    expect([(await tight.whole(0, "output", 0)).kind, (await tight.whole(1, "output", 0)).kind]).toEqual(["refused", "read"])
  })

  test("a text past the bound is cut for good: nothing is kept beside its row, and the read says why", async () => {
    const files = memFiles()
    const kept = transcript(files, manualClock(FAKE_START), PATH, WHOLES_BYTES)
    await kept.keep([cutTool("p".repeat(WHOLE_BYTES + 1))])
    expect(await kept.whole(0, "output", 0)).toEqual({ kind: "refused", why: "row 0's output was cut for good: it was 16 MiB and more, past the 16 MiB Tend keeps of one text, so the rest was not kept" })
    expect(await files.kind("/tend/turns/t-builder/whole")).toEqual({ kind: "missing" })
  })

  test("is let go with every other whole text of the conversation, and its row then says it is no longer kept", async () => {
    const kept = transcript(memFiles(), manualClock(FAKE_START), PATH, WHOLES_BYTES)
    await kept.keep([cutTool("x".repeat(KEPT_BYTES + 1))])
    await kept.dropWholes()
    expect(await kept.whole(0, "output", 0)).toEqual({ kind: "refused", why: "the whole of row 0's output is no longer kept: Tend lets the oldest go when a conversation holds more than it keeps of them, and all of them when it is started over" })
  })

  test("is read again by a transcript opened after a restart", async () => {
    const files = memFiles()
    const whole = "r".repeat(KEPT_BYTES * 3)
    await transcript(files, manualClock(FAKE_START), PATH, WHOLES_BYTES).keep([cutTool(whole)])
    expect((await readAll(transcript(files, manualClock(FAKE_START), PATH, WHOLES_BYTES), 0)).text).toBe(whole)
  })
})
