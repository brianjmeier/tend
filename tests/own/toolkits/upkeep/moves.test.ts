import { describe, expect, test } from "bun:test"

import { ASK_SEEN, WAITS, waitsOn, type AskSeen, type Waits } from "./moves"
import { WRITTEN, type Read } from "./written"

const READS: readonly Read[] = [...WRITTEN.map((written): Read => ({ kind: "written", written })), { kind: "unreadable", status: "sleeping" }]

const named = (read: Read): string => (read.kind === "written" ? read.written : "cannot be read")

const every = (ask: AskSeen): readonly (readonly [string, Waits])[] => READS.map((read) => [named(read), waitsOn(read, ask)] as const)

describe("what a ticket waits on is one pure function of its written status and whether an ask for it is open", () => {
  test("every status with every kind of ask gives exactly one of the five answers", () => {
    const answers = READS.flatMap((read) => ASK_SEEN.map((ask) => waitsOn(read, ask)))
    expect([answers.length, answers.every((one) => WAITS.includes(one))]).toEqual([24, true])
  })

  test("with an ask open, every readable open ticket waits on him; done and wontfix wait on nobody, and a status that cannot be read stays so", () => {
    expect(every("open")).toEqual([
      ["needs-triage", "him"],
      ["needs-info", "him"],
      ["ready-for-agent", "him"],
      ["ready-for-human", "him"],
      ["in-review", "him"],
      ["done", "closed"],
      ["wontfix", "closed"],
      ["cannot be read", "unreadable"],
    ])
  })

  test("with no ask open, the file alone answers, and an ask that cannot be read answers the same as none", () => {
    const alone: readonly (readonly [string, Waits])[] = [
      ["needs-triage", "keeper"],
      ["needs-info", "keeper"],
      ["ready-for-agent", "ready"],
      ["ready-for-human", "him"],
      ["in-review", "keeper"],
      ["done", "closed"],
      ["wontfix", "closed"],
      ["cannot be read", "unreadable"],
    ]
    expect([every("not open"), every("not readable")]).toEqual([alone, alone])
  })

  test("done and wontfix wait on nobody whatever the ask", () => {
    const closed = READS.filter((read) => read.kind === "written" && (read.written === "done" || read.written === "wontfix"))
    expect(closed.flatMap((read) => ASK_SEEN.map((ask) => waitsOn(read, ask)))).toEqual(Array.from({ length: 6 }, () => "closed"))
  })
})
