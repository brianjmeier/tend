import { describe, expect, test } from "bun:test"

import { garden } from "tend/testing"

import { ASK_SEEN, WAITS, waitsOn, type AskSeen, type Waits } from "./moves"
import { NO_WORK, type Stage, type Work } from "./work"
import { WRITTEN, type Read } from "./written"

const READS: readonly Read[] = [...WRITTEN.map((written): Read => ({ kind: "written", written })), { kind: "unreadable", status: "sleeping" }]

const FENNEL = garden({ toolkits: [], roles: [] }).home

const STAGES: readonly Stage[] = [
  { kind: "building" },
  { kind: "handed", round: 1 },
  { kind: "reviewing", round: 1, reviewer: FENNEL, reviewerName: "Sorrel" },
  { kind: "fixing", round: 2, reviewerName: "Sorrel", last: false },
  { kind: "fixing", round: 4, reviewerName: "Sorrel", last: true },
  { kind: "approved", round: 1, reviewerName: "Sorrel" },
]

const WORKS: readonly Work[] = [
  NO_WORK,
  ...STAGES.map((stage): Work => ({ kind: "building", tendy: FENNEL, name: "Fennel", since: 0, briefed: "b", stage })),
  { kind: "held", held: { by: "builder", reason: "The spec names no shelf.", earlier: false } },
  { kind: "held", held: { by: "builder", reason: "The spec names no shelf.", earlier: true } },
  { kind: "held", held: { by: "upkeep", bound: "reviewers" } },
  { kind: "held", held: { by: "upkeep", bound: "changes asked" } },
  { kind: "spent", why: null },
  { kind: "spent", why: "no role is called upkeep-builder" },
  { kind: "before the pass" },
]

const named = (read: Read): string => (read.kind === "written" ? read.written : "cannot be read")

const every = (ask: AskSeen, work: Work): readonly (readonly [string, Waits])[] => READS.map((read) => [named(read), waitsOn(read, ask, work)] as const)

const readyFor = (work: Work, ask: AskSeen): Waits => waitsOn({ kind: "written", written: "ready-for-agent" }, ask, work)

describe("what a ticket waits on is one pure function of its written status, whether an ask for it is open, and the work on it", () => {
  test("every status with every kind of ask and every work gives exactly one of the six answers", () => {
    const answers = READS.flatMap((read) => ASK_SEEN.flatMap((ask) => WORKS.map((work) => waitsOn(read, ask, work))))
    expect([answers.length, answers.every((one) => WAITS.includes(one))]).toEqual([READS.length * ASK_SEEN.length * WORKS.length, true])
  })

  test("with an ask open, every readable open ticket waits on him whatever the work; done and wontfix wait on nobody, and a status that cannot be read stays so", () => {
    const open: readonly (readonly [string, Waits])[] = [
      ["needs-triage", "him"],
      ["needs-info", "him"],
      ["ready-for-agent", "him"],
      ["ready-for-human", "him"],
      ["in-review", "him"],
      ["done", "closed"],
      ["wontfix", "closed"],
      ["cannot be read", "unreadable"],
    ]
    expect(WORKS.map((work) => every("open", work))).toEqual(WORKS.map(() => open))
  })

  test("with no work and no ask open, the file alone answers, and an ask that cannot be read answers the same as none", () => {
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
    expect([every("not open", NO_WORK), every("not readable", NO_WORK)]).toEqual([alone, alone])
  })

  test("done and wontfix wait on nobody whatever the ask and the work", () => {
    const closed = READS.filter((read) => read.kind === "written" && (read.written === "done" || read.written === "wontfix"))
    const answers = closed.flatMap((read) => ASK_SEEN.flatMap((ask) => WORKS.map((work) => waitsOn(read, ask, work))))
    expect(answers).toEqual(Array.from({ length: closed.length * ASK_SEEN.length * WORKS.length }, () => "closed"))
  })

  test("a ready ticket with no ask open is being built while its Builder builds, at every stage of its review, waits on the keeper when its Builder or Upkeep held it, spent or ready since before the pass, and is ready with no work", () => {
    const shown = (ask: AskSeen) => WORKS.map((work) => readyFor(work, ask))
    const expected: Waits[] = ["ready", ...STAGES.map((): Waits => "building"), "keeper", "keeper", "keeper", "keeper", "keeper", "keeper", "keeper"]
    expect([shown("not open"), shown("not readable")]).toEqual([expected, expected])
  })

  test("being built arises only from a ticket that reads ready-for-agent: every other status answers as its file alone with any work", () => {
    const others = READS.filter((read) => read.kind !== "written" || read.written !== "ready-for-agent")
    const answers = others.flatMap((read) => ASK_SEEN.flatMap((ask) => WORKS.map((work) => [waitsOn(read, ask, work), waitsOn(read, ask, NO_WORK)])))
    expect([answers.some(([withWork]) => withWork === "building"), answers.every(([withWork, alone]) => withWork === alone)]).toEqual([false, true])
  })
})
