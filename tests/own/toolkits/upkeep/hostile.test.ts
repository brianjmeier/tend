import { describe, expect, test } from "bun:test"

import type { Answer, Json } from "tend"

import { boardOf, folderWords, type Landing } from "./shown"
import { NO_BUILDS } from "./builds"
import { NO_WORK } from "./work"
import { EVIDENCE_CHARS, EVIDENCE_LINES, TITLE_CHARS, WORDS_CHARS } from "./bounds"
import { planted, README_ORDER, repositoryOf, TICKETS } from "./fixtures"
import { foldWords, masked } from "./fold"
import { headerOf, readmeOrder } from "./parse"
import type { Call, Words } from "./record"
import { writtenOf } from "./written"
import { marked } from "./brief"
import { isCommit, patchIdOf } from "./review"

const LONG = 200_000

const RUNS = ["a", " ", "\t", "\r", "\u2028", "\u2029", "\u0085", "](a", "/issues/", "7", "."]

const ENDS = ["", "x", "\r", "\u2028", "\u2029", "\u0085", ")"]

const runOf = (shape: string, chars: number): string => shape.repeat(Math.ceil(chars / shape.length)).slice(0, chars)

const shapes = (chars: number): readonly string[] => RUNS.flatMap((run) => {
  const body = runOf(run, chars)
  return ENDS.map((end) => `${body}${end}`)
})

const each = (openings: readonly string[], read: (text: string) => unknown): number => {
  let count = 0
  for (const shape of shapes(LONG)) {
    for (const opening of openings) {
      read(`${opening}${shape}`)
      count++
    }
  }
  return count
}

const ASKED = 2_000

const UNMARKED_LINE = /(?:^|[\r\n\u2028\u2029\u0085])(?!\| )/

const NOW = Date.parse("2026-01-10T09:00:00Z")

const LANDED_HERE: Landing = { kind: "not in your build", commit: "aaaa1111", at: NOW / 1000 }

const called = (said: string): Call => ({ call: "lamp.light", at: "2026-01-10T09:00:00.000Z", outcome: "refused", said })

const atTheLimits = (shape: string): Words => ({ title: runOf(shape, TITLE_CHARS), tried: runOf(shape, WORDS_CHARS), happened: runOf(shape, WORDS_CHARS), expected: runOf(shape, WORDS_CHARS), evidence: Array.from({ length: EVIDENCE_LINES }, () => runOf(shape, EVIDENCE_CHARS)) })

describe("every parser and pattern in Upkeep reads 200,000 characters of every hostile shape in one pass", () => {
  test("a hand-in's commit and the patch id git answers, after a commit's opening", () => {
    const openings = ["", "a".repeat(39), "a".repeat(40), "a ".repeat(20)]
    const count = each(openings, (input) => {
      expect(isCommit(input)).toBe(false)
      const patch = patchIdOf(input)
      if (input.startsWith("a ")) expect(patch).toBe("a")
    })
    expect(count).toBe(308)
  }, ASKED)

  test("a verdict's words and a spec shown to a Reviewer: every line stands marked, whatever ends it", () => {
    const unmarked = ["", "| \r\n"].flatMap((opening) => shapes(LONG).map((shape) => UNMARKED_LINE.test(marked(`${opening}${shape}`))))
    expect(unmarked.some(Boolean)).toBe(false)
  }, ASKED)

  test("a ticket's header, after each field's name and the title's mark", () => {
    expect(each(["", "ID:", "ID: ", "Status: ", "Created: ", "# ", "# T-1 — "], headerOf)).toBe(539)
  }, ASKED)

  test("the README's links, after a link's opening and an issues folder", () => {
    expect(each(["", "](", "[a](", "](x/issues/", "](x/issues/1"], readmeOrder)).toBe(385)
  }, ASKED)

  test("a status and a folder's words", () => {
    expect(each(["", "done", "ready-for-agent"], writtenOf) + each(["", "a-", "a-2026-01-01"], folderWords)).toBe(462)
  }, ASKED)

  test("a refusal's masked words, after a time and an id", () => {
    expect(each(["", "2026-01-01T", "o/shed#"], masked)).toBe(231)
  }, ASKED)

  test("the words a report folds on: a refusal of any length beside a report at Upkeep's limits", () => {
    const folded = RUNS.flatMap((run) => shapes(LONG).map((said) => foldWords(atTheLimits(run), [called(said), called(`the shelf ${said}`)])))
    expect(folded).toHaveLength(847)
  }, ASKED)

  test("a board drawn from tickets whose path, folder, title, status and a Builder's reason for holding are each a hostile run", () => {
    const seen = shapes(LONG / 10).map((shape) => ({ ticket: { path: `backlog/${shape}/issues/1${shape}.md`, folder: `${shape}-2026-01-01`, header: { id: shape, title: null, status: shape, created: null, landed: shape }, order: null, blob: shape, passed: true }, named: null, landing: LANDED_HERE }))
    expect((boardOf(seen, () => "not open", (ticket) => (ticket.path.length % 2 === 0 ? NO_WORK : { kind: "held", held: { by: "builder", reason: ticket.blob, earlier: true } }), NO_BUILDS, NOW, () => null, { kind: "fetched", good: NOW, why: null }) as { readonly items: readonly unknown[] }).items.length).toBeGreaterThan(0)
  }, ASKED)
})

describe("the backlog read through git, with a hostile path, ticket and commit", () => {
  test.each(RUNS)("every end after a run of %j, in the listing, a ticket's text and a commit's message", async (run) => {
    const read = await Promise.all(
      ENDS.map(async (end) => {
        const planting = planted()
        const shape = `${runOf(run, LONG)}${end}`
        const files = new Map([
          ["backlog/README.md", `](${shape}`],
          ["backlog/f/issues/01-a.md", `ID: F-01\nStatus: in-review\nCreated: 2026-01-01\nID: ${shape}\n# ${shape}`],
          [`backlog/f/issues/1${runOf(run, 1_000)}${end}.md`, shape],
        ])
        planting.serve({ head: "0123456789abcdef0123456789abcdef01234567", files, before: [] }, [{ at: "2026-01-05T09:00:00Z", message: `F-01 ${shape}` }])
        return (await planting.board()).items.length
      }),
    )
    expect(read.every((count) => count > 0)).toBe(true)
  }, ASKED)
})

const SENSOR = "backlog/shelf-lights/issues/20-motion-sensor.md"

const ANSWER = { label: "Shim the leg", consequence: "the bench is fixed today" }

const hostileCalls = (shape: string): readonly (readonly [string, Json])[] => [
  ["upkeep.ticket", { ticket: shape, trouble: "k" }],
  ["upkeep.ticket", { ticket: SENSOR, trouble: shape }],
  ["upkeep.join", { ticket: shape, into: SENSOR }],
  ["upkeep.join", { ticket: SENSOR, into: shape }],
  ["upkeep.ask", { ticket: shape, question: "Which leg?", answers: [ANSWER, ANSWER] }],
  ["upkeep.ask", { ticket: SENSOR, question: shape, answers: [ANSWER, ANSWER] }],
  ["upkeep.ask", { ticket: SENSOR, question: "Which leg?", answers: [ANSWER, { label: shape, consequence: "x" }] }],
  ["upkeep.ask", { ticket: SENSOR, question: "Which leg?", answers: [ANSWER, { label: "x", consequence: shape }] }],
  ["upkeep.drop", { trouble: shape, why: "x" }],
  ["upkeep.drop", { trouble: "k", why: shape }],
  ["upkeep.first", { ticket: shape }],
]

const OVER = /, over the \d+ Upkeep keeps/

const refusedOver = (answer: Answer): boolean => answer.kind === "refused" && answer.refusal.kind.kind === "invalid" && OVER.test(answer.refusal.why)

describe("every input of the keeper's tools is bounded before anything reads it", () => {
  test.each(RUNS)("a run of %j, 200,000 characters long, in each text the tools take, is refused by its limit, and nothing is asked or kept", async (run) => {
    const planting = planted()
    planting.serve(repositoryOf("1111111111111111111111111111111111111111", TICKETS, README_ORDER), [])
    const keeper = planting.g.tendOf(planting.keeper)
    const shape = runOf(run, LONG)
    const answers = await Promise.all(hostileCalls(shape).map(([name, input]) => keeper.call(name, input)))
    expect([answers.filter((one) => !refusedOver(one)), planting.g.record().asks, await planting.kept(), planting.ran()]).toEqual([[], [], {}, []])
  })
})
