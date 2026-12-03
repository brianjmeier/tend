import { describe, expect, test } from "bun:test"

import { foldOf, masked } from "./fold"
import type { Call, Words } from "./record"

const report = (title: string, happened: string): Words => ({ title, tried: "I lit the lamp on the shelf.", happened, expected: "The lamp to light.", evidence: [] })

const called = (call: string, outcome: Call["outcome"], said: string | null): Call => ({ call, at: "2026-12-02T09:00:00.000Z", outcome, said })

const SHELF_STUCK = "the shelf o/shed#41 is held by t-4f2a since 2026-12-02T08:59:12.004Z\nsecond line the report never quotes"

describe("masked, the words of a refusal with its ids, numbers and times taken out", () => {
  test("ids, numbers and times read as #, and case and spacing do not count", () => {
    expect(masked("The shelf  o/shed#41 is held by t-4f2a since 2026-12-02T08:59:12.004Z, 3 times")).toBe("the shelf o/shed## is held by # since #, # times")
  })
})

describe("foldOf, the key two filings of the same trouble share", () => {
  test("a report quoting the first line of the last refused call's why folds on that call, whatever its ids, numbers and times", () => {
    const first = foldOf(report("Lamp refused", "It said: the shelf o/shed#41 is held by t-4f2a since 2026-12-02T08:59:12.004Z"), [called("lamp.light", "refused", SHELF_STUCK), called("shelf.peek", "done", null)])
    const again = foldOf(report("The lamp will not light", "the shelf o/shed#97 is held by t-9c1e since 2026-12-02T11:02:40.000Z"), [called("lamp.light", "refused", SHELF_STUCK.replace("#41", "#97"))])
    expect([first, again]).toEqual(["call:lamp.light:the shelf o/shed## is held by # since #", "call:lamp.light:the shelf o/shed## is held by # since #"])
  })

  test("of two troubled calls the report quotes, the later one keys it, and a failed call counts as a refused one", () => {
    const calls = [called("lamp.light", "refused", "the wick is wet"), called("shelf.put", "failed", "the shelf is full"), called("lamp.light", "done", null)]
    expect(foldOf(report("Two things broke", "First the wick is wet, then the shelf is full."), calls)).toBe("call:shelf.put:the shelf is full")
  })

  test("a troubled call the report does not quote, a call that went well and no calls at all fold on the title, spacing and case aside", () => {
    const unquoted = foldOf(report("  The Lamp   will not light ", "Nothing happened."), [called("lamp.light", "refused", "the wick is wet")])
    const fine = foldOf(report("The lamp will not light", "done"), [called("lamp.light", "done", null), called("lamp.wait", "queued", "the oil")])
    expect([unquoted, fine, foldOf(report("The lamp will not light", "x"), [])]).toEqual(["words:the lamp will not light", "words:the lamp will not light", "words:the lamp will not light"])
  })

  test("a title differing by a number is another trouble: only exact repeats fold on words", () => {
    expect(foldOf(report("Lamp 2 will not light", "x"), [])).not.toBe(foldOf(report("Lamp 3 will not light", "x"), []))
  })
})
