import { describe, expect, test } from "bun:test"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { closeComment, giveUpComment, heldComment, heldReplyComment, OFF_HOURS_DISMISSAL, reviewBodyOf } from "./lanes"
import type { PullRequest, Review } from "./memory"
import { repliesAs } from "./reply-outcome"
import { applied, bodyOf, freshRun, closingOf, LEAVES, REFUSED_SYMBOLS, SIGN_OFFS, type ProgressCall } from "./run-comment"

const HEAD = "1234567".padEnd(40, "a")
const call = (step: string, fields: Partial<ProgressCall> = {}): ProgressCall => ({ step, detail: null, outcome: null, after: null, experiment: null, done: false, finding: false, ...fields })
const checked = [
  call("Understand the change", { done: true, outcome: "PDF chunks are registered with their page ranges" }),
  call("Mutation testing", { experiment: { kind: "mutation testing", line: "graph-commit.ts:40-88: an off-by-one goes unnoticed", symbol: "🍁", counts: { caught: 11, missed: 1, runs: null } } }),
].reduce(applied, freshRun("review", HEAD)).steps
const review = (over: Partial<Review> = {}): Review => ({ kind: "reviewed", head: HEAD, summary: "The ranges are recorded at commit.", verdict: "APPROVE", findings: [], land: true, heldFor: [], why: "covered", checked, ...over })

describe("a posted review speaks in Tend's voice", () => {
  test("each verdict has its header line, right after the close marker", () => {
    expect(reviewBodyOf(review(), "e1").split("\n").slice(0, 2)).toEqual([`<!-- tend:close head=${HEAD} -->`, "🌿 Tend approves head 1234567."])
    expect(reviewBodyOf(review({ verdict: "REQUEST_CHANGES", findings: ["a.ts:1 — leak", "b.ts:2 — race"] }), "e1").split("\n")[1]).toBe("🌿 Tend asks for changes at head 1234567: 2 findings below.")
    expect(reviewBodyOf(review({ verdict: "REQUEST_CHANGES", findings: ["a.ts:1 — leak"] }), "e1").split("\n")[1]).toBe("🌿 Tend asks for changes at head 1234567: 1 finding below.")
  })

  test("what we checked shows the worked steps and experiments, never the steps still to come, then the summary, the findings and the sign-off before the effect marker", () => {
    const body = reviewBodyOf(review({ verdict: "REQUEST_CHANGES", findings: ["a.ts:1 — leak"] }), "e1")
    expect(body).toContain("What we checked:\nUnderstand the change: PDF chunks are registered with their page ranges\nMutation testing\n🍁 graph-commit.ts:40-88: an off-by-one goes unnoticed (11 of 12 caught)")
    expect(body).not.toContain("Security boundaries")
    expect(body.indexOf("The ranges are recorded")).toBeLessThan(body.indexOf("- a.ts:1 — leak"))
    expect(body.split("\n").slice(-2)).toEqual([closingOf(`<!-- tend:close head=${HEAD} -->e1`), "<!-- tend:review-effect id=e1 -->"])
  })

  test("the body is the same each time it is rendered, so a re-post matches what GitHub holds", () => {
    expect(reviewBodyOf(review(), "e1")).toBe(reviewBodyOf(JSON.parse(JSON.stringify(review())) as Review, "e1"))
    expect(reviewBodyOf(review({ checked: undefined }), "e1")).not.toContain("What we checked")
  })

  test("the off-hours dismissal says it in the station's voice", () => {
    expect(OFF_HOURS_DISMISSAL("abc1234")).toBe("🍂 Fixed in abc1234. Outside working hours only the allowed review bots review here, so this review is dismissed; ask again in working hours if it still stands.")
  })
})

const LEAF_SET: readonly string[] = Object.values(LEAVES)
const symbolsIn = (text: string) => [...text.matchAll(/\p{Extended_Pictographic}️?|[☀-➿ༀ-࿿⸀-⹿\u{16900}-\u{16AFF}]️?/gu)].map((match) => match[0])
const REFUSED: readonly string[] = [...REFUSED_SYMBOLS, "running as"]
const withoutSignOffs = (text: string) => SIGN_OFFS.reduce((rest, signOff) => rest.replaceAll(signOff, ""), text)
const refusesNone = (text: string) => {
  expect(REFUSED.filter((refused) => text.includes(refused))).toEqual([])
  expect(text.replaceAll("☘️", "")).not.toContain("☘")
  expect(withoutSignOffs(text)).not.toContain(LEAVES.wind)
}
const isInVoice = (text: string) => {
  refusesNone(text)
  expect(symbolsIn(withoutSignOffs(text)).filter((symbol) => !LEAF_SET.includes(symbol))).toEqual([])
}

describe("everything the station writes on GitHub uses only the leaf set", () => {
  const pr = { gh: { head: HEAD } } as PullRequest
  test("every text builder's output", () => {
    const run = [call("Understand the change", { done: true, outcome: "read it" }), call("Exercise the changed behavior", { experiment: { kind: "race", line: "raced two writers", symbol: "🔥", counts: { caught: null, missed: null, runs: 3 } } })].reduce(applied, freshRun("review", HEAD))
    const texts = [
      bodyOf("tend", run, "brian", 0),
      bodyOf("tend", { ...run, ending: { kind: "posted", verdict: "APPROVE" } }, "brian", 0),
      bodyOf("tend", { ...run, ending: { kind: "held" } }, "brian", 0),
      bodyOf("tend", { ...freshRun("fix", HEAD), ending: { kind: "pushed", commit: HEAD, line: "done" } }, "brian", 0),
      bodyOf("tend", { ...freshRun("fix", HEAD), ending: { kind: "prepared", line: "done" } }, "brian", 0),
      bodyOf("tend", { ...freshRun("fix", HEAD), ending: { kind: "stopped", why: "gone" } }, "brian", 0),
      reviewBodyOf(review(), "e1"),
      reviewBodyOf(review({ verdict: "REQUEST_CHANGES", findings: ["x"] }), "e1"),
      closeComment(HEAD, "did not start"),
      giveUpComment(pr, { count: 4, why: "crashed", retryable: true } as Parameters<typeof giveUpComment>[1]),
      heldComment(review({ land: false }), "brian", null),
      heldComment(review({ land: false }), "brian", "b".repeat(40)),
      heldReplyComment(HEAD, "brian"),
      OFF_HOURS_DISMISSAL("abc1234"),
      ...repliesAs([{ threadId: "T", body: "a", outcome: "fixed", commit: HEAD }, { threadId: "T", body: "b", outcome: "no-change" }, { threadId: "T", body: "c", outcome: "asked" }], { isFixer: true, isCommitsOnly: false, me: "brian" }).map((reply) => reply.body),
    ]
    for (const text of texts) isInVoice(text)
  })

  test("no station source writes a refused symbol, a text-form ☘, or ༄ outside the sign-off", () => {
    const directories = [import.meta.dir, join(import.meta.dir, "../../stations/fixers")]
    const sources = directories.flatMap((directory) => readdirSync(directory).filter((name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && name !== "run-comment.ts").map((name) => join(directory, name)))
    for (const path of sources) refusesNone(readFileSync(path, "utf8"))
  })
})
