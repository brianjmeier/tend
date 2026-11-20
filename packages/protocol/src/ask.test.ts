import { describe, expect, test } from "bun:test"

import { ask, askerOf, askPage, signInHost } from "./ask"
import { decodeWith } from "./decode"
import { TendyId } from "./ids"

const anAsk = (options: readonly unknown[]): unknown => ({
  id: "ask-7",
  from: "t-quiet-heron",
  askedBy: "tendy",
  context: "Two ticket sources.",
  questions: [{ question: "Which wins?", options, several: false, ownWords: "none" }],
  wait: { kind: "blocks" },
  raisedAt: "2026-10-28T10:02:00Z",
  answerBy: "2026-10-28T12:00:00Z",
  field: { kind: "choice" },
})

const option = (label: string, lean: boolean): unknown => ({ label, consequence: `${label} wins`, lean, whole: null })

describe("an ask", () => {
  test("carries when it wants an answer by, and the asker's lean on at most one option", () => {
    const decoded = decodeWith(ask, anAsk([option("Linear", true), option("GitHub", false)]))
    expect(decoded.kind === "decoded" && decoded.value.answerBy).toBe("2026-10-28T12:00:00Z")
    expect(decodeWith(ask, anAsk([option("Linear", true), option("GitHub", true)]))).toEqual({
      kind: "refused",
      why: 'value.questions[0]: 2 options lean in "Which wins?"; at most one may',
    })
  })

  test("is refused without its answer-by time or with a field it does not name", () => {
    const { answerBy: _, ...without } = anAsk([]) as Record<string, unknown>
    expect(decodeWith(ask, without).kind).toBe("refused")
    expect(decodeWith(ask, { ...(anAsk([]) as object), priority: "high" }).kind).toBe("refused")
    expect(decodeWith(ask, { ...(anAsk([]) as object), wait: "blocks" }).kind).toBe("refused")
  })

  test("says who asked it, a Tendy or its program, and how each question is answered: one pick or several, and words shown, masked or none", () => {
    const decoded = decodeWith(ask, { ...(anAsk([option("Unit", false)]) as object), askedBy: "program", questions: [{ question: "Which?", options: [option("Unit", false)], several: true, ownWords: "masked" }] })
    expect(decoded.kind === "decoded" && [decoded.value.askedBy, decoded.value.questions[0]?.several, decoded.value.questions[0]?.ownWords]).toEqual(["program", true, "masked"])
    expect(decodeWith(ask, { ...(anAsk([]) as object), askedBy: "person" }).kind).toBe("refused")
    expect(decodeWith(ask, { ...(anAsk([]) as object), questions: [{ question: "Which?", options: [], several: false, ownWords: "hidden" }] }).kind).toBe("refused")
    const { askedBy: _, ...unsaid } = anAsk([]) as Record<string, unknown>
    expect(decodeWith(ask, unsaid).kind).toBe("refused")
  })

  test("is asked by a Tendy; the person and Tend ask nothing", () => {
    const tendy = TendyId.spelled("t-quiet-heron")
    expect(askerOf({ kind: "tendy", tendy })).toBe(tendy)
    expect([askerOf({ kind: "person" }), askerOf({ kind: "tend" })]).toEqual([null, null])
  })

  test("a secret or sign-in field names the page it opens; a choice opens none", () => {
    expect(askPage({ kind: "choice" })).toBeNull()
    expect(askPage({ kind: "secret", signIn: null })).toBeNull()
    expect(askPage({ kind: "secret", signIn: "https://accounts.example.com/o" })).toBe("https://accounts.example.com/o")
    expect(askPage({ kind: "signIn", url: "https://github.com/login/device" })).toBe("https://github.com/login/device")
  })

  test("a sign-in page shows its host only for a plain https address", () => {
    expect(signInHost("https://github.com/login/device")).toBe("github.com")
    expect([signInHost("http://github.com"), signInHost("https://user:pw@github.com"), signInHost("not a url")]).toEqual([null, null, null])
  })
})
