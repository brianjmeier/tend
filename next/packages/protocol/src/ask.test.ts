import { describe, expect, test } from "bun:test"

import { ask, askerOf, askPage, signInHost } from "./ask"
import { decodeWith } from "./decode"
import { SessionId, TendyId } from "./ids"

const anAsk = (options: readonly unknown[]): unknown => ({
  id: "ask-7",
  from: { kind: "session", session: "s-quiet-heron" },
  context: "Two ticket sources.",
  questions: [{ question: "Which wins?", options }],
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

  test("is asked by a session or a code Tendy; the person, Tend and another machine ask nothing", () => {
    const session = SessionId.spelled("s-quiet-heron")
    const tendy = TendyId.spelled("github")
    expect(askerOf({ kind: "session", session })).toEqual({ kind: "session", session })
    expect(askerOf({ kind: "tendy", tendy })).toEqual({ kind: "tendy", tendy })
    expect([askerOf({ kind: "person" }), askerOf({ kind: "tend" }), askerOf({ kind: "machine", machine: "devbox" })]).toEqual([null, null, null])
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
