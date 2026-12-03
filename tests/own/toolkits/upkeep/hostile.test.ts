import { describe, expect, test } from "bun:test"

import { boardOf, folderWords } from "./shown"
import { EVIDENCE_CHARS, EVIDENCE_LINES, TITLE_CHARS, WORDS_CHARS } from "./bounds"
import { planted } from "./fixtures"
import { foldWords, masked } from "./fold"
import { headerOf, readmeOrder } from "./parse"
import type { Call, Words } from "./record"
import { writtenOf } from "./written"

const LONG = 200_000

const RUNS = ["a", " ", "\t", "\r", "\u2028", "\u2029", "\u0085", "](a", "/issues/", "7", "."]

const ENDS = ["", "x", "\r", "\u2028", "\u2029", "\u0085", ")"]

const runOf = (shape: string, chars: number): string => shape.repeat(Math.ceil(chars / shape.length)).slice(0, chars)

const shapes = (chars: number): readonly string[] => RUNS.flatMap((run) => ENDS.map((end) => `${runOf(run, chars)}${end}`))

const each = (openings: readonly string[], read: (text: string) => unknown): number => {
  const inputs = openings.flatMap((opening) => shapes(LONG).map((shape) => `${opening}${shape}`))
  inputs.forEach(read)
  return inputs.length
}

const ASKED = 2_000

const NOW = Date.parse("2026-01-10T09:00:00Z")

const called = (said: string): Call => ({ call: "lamp.light", at: "2026-01-10T09:00:00.000Z", outcome: "refused", said })

const atTheLimits = (shape: string): Words => ({ title: runOf(shape, TITLE_CHARS), tried: runOf(shape, WORDS_CHARS), happened: runOf(shape, WORDS_CHARS), expected: runOf(shape, WORDS_CHARS), evidence: Array.from({ length: EVIDENCE_LINES }, () => runOf(shape, EVIDENCE_CHARS)) })

describe("every parser and pattern in Upkeep reads 200,000 characters of every hostile shape in one pass", () => {
  test("a ticket's header, after each field's name and the title's mark", () => {
    expect(each(["", "ID:", "ID: ", "Status: ", "Created: ", "# ", "# T-1 — "], headerOf)).toBe(539)
  }, ASKED)

  test("the README's links, after a link's opening and an issues folder", () => {
    expect(each(["", "](", "[a](", "](x/issues/", "](x/issues/1"], readmeOrder)).toBe(385)
  }, ASKED)

  test("a status's spelling and a folder's words", () => {
    expect(each(["", "done (", "doing — "], writtenOf) + each(["", "a-", "a-2026-01-01"], folderWords)).toBe(462)
  }, ASKED)

  test("a refusal's masked words, after a time and an id", () => {
    expect(each(["", "2026-01-01T", "o/shed#"], masked)).toBe(231)
  }, ASKED)

  test("the words a report folds on: a refusal of any length beside a report at Upkeep's limits", () => {
    const folded = RUNS.flatMap((run) => shapes(LONG).map((said) => foldWords(atTheLimits(run), [called(said), called(`the shelf ${said}`)])))
    expect(folded).toHaveLength(847)
  }, ASKED)

  test("a board drawn from tickets whose path, folder, title and status are each a hostile run", () => {
    const seen = shapes(LONG / 10).map((shape) => ({ ticket: { path: `backlog/${shape}/issues/1${shape}.md`, folder: `${shape}-2026-01-01`, header: { id: shape, title: null, status: shape, created: null }, order: null }, named: null }))
    expect((boardOf(seen, NOW, () => null, { kind: "fetched", good: NOW, why: null }) as { readonly items: readonly unknown[] }).items.length).toBeGreaterThan(0)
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
        planting.serve({ head: "0123456789abcdef0123456789abcdef01234567", files }, [{ at: "2026-01-05T09:00:00Z", message: `F-01 ${shape}` }])
        return (await planting.board()).items.length
      }),
    )
    expect(read.every((count) => count > 0)).toBe(true)
  }, ASKED)
})
