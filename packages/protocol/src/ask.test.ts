import { describe, expect, test } from "bun:test"

import { ask, askerOf, askPage, beforeWants, questionsOf, questionsRefusal, NO_OPTIONS, NO_QUESTIONS, signInHost, type Call, type Question } from "./ask"
import { decodeWith } from "./decode"
import { TendyId } from "./ids"

const anAsk = (options: readonly unknown[]): unknown => ({
  id: "ask-7",
  from: "t-quiet-heron",
  askedBy: "tendy",
  key: "ticket-source",
  holdsUp: "the import of tickets",
  version: 1,
  changes: [],
  argument: { kind: "none" },
  context: "Two ticket sources.",
  raisedAt: "2026-10-28T10:02:00Z",
  answerBy: "2026-10-28T12:00:00Z",
  wants: answering([{ question: "Which wins?", options, several: false, ownWords: "none" }]),
})

const answering = (questions: readonly unknown[]): unknown => ({ kind: "answer", questions, wait: { kind: "blocks" } })

const option = (label: string, lean: boolean): unknown => ({ label, consequence: `${label} wins`, lean, whole: null })

describe("an ask", () => {
  test("carries when it wants an answer by, and the asker's lean on at most one option", () => {
    const decoded = decodeWith(ask, anAsk([option("Linear", true), option("GitHub", false)]))
    expect(decoded.kind === "decoded" && decoded.value.answerBy).toBe("2026-10-28T12:00:00Z")
    expect(decodeWith(ask, anAsk([option("Linear", true), option("GitHub", true)]))).toEqual({
      kind: "refused",
      why: 'value.wants.questions[0]: 2 options lean in "Which wins?"; at most one may',
    })
  })

  test("is refused without its answer-by time or with a field it does not name", () => {
    const { answerBy: _, ...without } = anAsk([]) as Record<string, unknown>
    expect(decodeWith(ask, without).kind).toBe("refused")
    expect(decodeWith(ask, { ...(anAsk([]) as object), priority: "high" }).kind).toBe("refused")
    expect(decodeWith(ask, { ...(anAsk([]) as object), wants: { kind: "answer", questions: [], wait: "blocks" } }).kind).toBe("refused")
    expect(decodeWith(ask, { ...(anAsk([]) as object), wants: { kind: "trouble", trouble: { kind: "unrevived", why: "kept" } } }).kind).toBe("refused")
  })

  test("says who asked it, a Tendy or its program, and how each question is answered: one pick or several, and words shown, masked or none", () => {
    const decoded = decodeWith(ask, { ...(anAsk([option("Unit", false)]) as object), askedBy: "program", wants: answering([{ question: "Which?", options: [option("Unit", false)], several: true, ownWords: "masked" }]) })
    expect(decoded.kind === "decoded" && [decoded.value.askedBy, questionsOf(decoded.value)[0]?.several, questionsOf(decoded.value)[0]?.ownWords]).toEqual(["program", true, "masked"])
    expect(decodeWith(ask, { ...(anAsk([]) as object), askedBy: "person" }).kind).toBe("refused")
    expect(decodeWith(ask, { ...(anAsk([]) as object), wants: answering([{ question: "Which?", options: [], several: false, ownWords: "hidden" }]) }).kind).toBe("refused")
    const { askedBy: _, ...unsaid } = anAsk([]) as Record<string, unknown>
    expect(decodeWith(ask, unsaid).kind).toBe("refused")
  })

  test("carries its key, what waiting on it holds up, its version and each change with when and whether its options changed", () => {
    const change = { at: "2026-10-28T10:30:00Z", why: "GitHub was measured too slow", options: "changed" }
    const decoded = decodeWith(ask, { ...(anAsk([option("Linear", true)]) as object), version: 2, changes: [change] })
    expect(decoded).toEqual({ kind: "decoded", value: expect.objectContaining({ key: "ticket-source", holdsUp: "the import of tickets", version: 2, changes: [change] }) })
    expect(decodeWith(ask, { ...(anAsk([]) as object), changes: [{ ...change, options: "some" }] }).kind).toBe("refused")
  })

  test("is refused on the wire without its argument, and names a page of its asker's board or none", () => {
    const { argument: _, ...without } = anAsk([]) as Record<string, unknown>
    const paged = decodeWith(ask, { ...(anAsk([]) as object), argument: { kind: "page", region: "canvas" } })
    expect(decodeWith(ask, without).kind).toBe("refused")
    expect(paged).toEqual({ kind: "decoded", value: expect.objectContaining({ argument: { kind: "page", region: "canvas" } }) })
  })

  test("an ask kept before it had a key reads with no key, no holds-up line, as its first version, never changed", () => {
    const { key: _key, holdsUp: _holdsUp, version: _version, changes: _changes, ...kept } = anAsk([]) as Record<string, unknown>
    expect(decodeWith(ask, kept)).toEqual({ kind: "decoded", value: expect.objectContaining({ key: null, holdsUp: null, version: 1, changes: [] }) })
  })

  test("is asked by a Tendy; the person and Tend ask nothing", () => {
    const tendy = TendyId.spelled("t-quiet-heron")
    expect(askerOf({ kind: "tendy", tendy })).toBe(tendy)
    expect([askerOf({ kind: "person" }), askerOf({ kind: "tend" })]).toEqual([null, null])
  })

  test("a call for a secret or a sign-in names the page it opens; one for an answer or a look opens none", () => {
    const waits = { questions: [], wait: { kind: "blocks" } } as const
    expect(askPage({ kind: "answer", ...waits })).toBeNull()
    expect(askPage({ kind: "look", what: "the demo", at: { kind: "none" } })).toBeNull()
    expect(askPage({ kind: "secret", signIn: null, ...waits })).toBeNull()
    expect(askPage({ kind: "secret", signIn: "https://accounts.example.com/o", ...waits })).toBe("https://accounts.example.com/o")
    expect(askPage({ kind: "signIn", url: "https://github.com/login/device", ...waits })).toBe("https://github.com/login/device")
  })

  test("a sign-in page shows its host only for a plain https address", () => {
    expect(signInHost("https://github.com/login/device")).toBe("github.com")
    expect([signInHost("http://github.com"), signInHost("https://user:pw@github.com"), signInHost("not a url")]).toEqual([null, null, null])
  })

  test("an ask kept before a call said what it wants, with its field, questions and wait beside each other, reads as the call it is now", () => {
    const { wants: _wants, ...rest } = anAsk([option("Linear", true)]) as Record<string, unknown>
    const questions: readonly Question[] = [{ question: "Which wins?", options: [{ label: "Linear", consequence: "Linear wins", lean: true, whole: null }], several: false, ownWords: "none", settings: null }]
    const old = (field: unknown) => decodeWith(ask, { ...rest, questions, wait: { kind: "assumption", assumption: "Linear" }, field })
    const wantsOf = (read: ReturnType<typeof old>) => (read.kind === "decoded" ? read.value.wants : read.why)
    expect([old({ kind: "choice" }), old({ kind: "secret", signIn: null }), old({ kind: "signIn", url: "https://github.com/login/device" })].map(wantsOf)).toEqual([
      { kind: "answer", questions, wait: { kind: "assumption", assumption: "Linear" } },
      { kind: "secret", signIn: null, questions, wait: { kind: "assumption", assumption: "Linear" } },
      { kind: "signIn", url: "https://github.com/login/device", questions, wait: { kind: "assumption", assumption: "Linear" } },
    ])
    expect(old({ kind: "notice" }).kind).toBe("refused")
  })

  test("a reader from before calls said what they want is sent the field, questions and wait it reads, and a look as a reminder with no questions saying what to look at and where", () => {
    const read = decodeWith(ask, anAsk([option("Linear", true)]))
    if (read.kind !== "decoded") throw new Error(read.why)
    const call: Call = read.value
    const look: Call = { ...call, context: "", wants: { kind: "look", what: "The demo of the refunds page is up", at: { kind: "link", url: "https://example.com/demo" } } }
    const then = (one: Call) => {
      const { wants: _wants, ...rest } = one
      return rest
    }
    expect([beforeWants(call), beforeWants(look)]).toEqual([
      { ...then(call), questions: questionsOf(call), wait: { kind: "blocks" }, field: { kind: "choice" } },
      { ...then(look), askedBy: "reminder", context: "The demo of the refunds page is up\n\nhttps://example.com/demo", questions: [], wait: { kind: "nothing" }, field: { kind: "choice" } },
    ])
    expect(decodeWith(ask, beforeWants(call))).toEqual({ kind: "decoded", value: call })
  })

  test("an ask with no question, or a question with no option, is refused, as the person answers by picking", () => {
    const one = { question: "Which wins?", options: [{ label: "Linear", consequence: "Linear wins", lean: true, whole: null }], several: false }
    expect([questionsRefusal([]), questionsRefusal([{ ...one, options: [] }]), questionsRefusal([one])]).toEqual([NO_QUESTIONS, NO_OPTIONS, null])
  })
})
