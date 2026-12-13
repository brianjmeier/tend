import { describe, expect, test } from "bun:test"

import { foldOf, foldWords, masked } from "./fold"
import type { Call, Words } from "./record"

const report = (title: string, happened: string): Words => ({ title, tried: "I lit the lamp on the shelf.", happened, expected: "The lamp to light.", evidence: [] })

const called = (call: string, outcome: Call["outcome"], said: string | null): Call => ({ call, at: "2026-12-02T09:00:00.000Z", outcome, said })

const SHELF_STUCK = "the shelf o/shed#41 is held by t-4f2a since 2026-12-02T08:59:12.004Z\nsecond line the report never quotes"

describe("masked, the words of a refusal with its ids, numbers and times taken out", () => {
  test("ids, numbers and times read as #, and case and spacing do not count", () => {
    expect(masked("The shelf  o/shed#41 is held by t-4f2a since 2026-12-02T08:59:12.004Z, 3 times")).toBe("the shelf o/shed## is held by # since #, # times")
  })

  test("a run of two hundred thousand letters with no digit is masked in one pass", () => {
    const run = "a".repeat(200_000)
    expect(masked(`${run} 41`)).toBe(`${run} #`)
  })
})

describe("foldWords, the words two filings of the same trouble share", () => {
  test("a report quoting the first line of the last refused call's why folds on that call, whatever its ids, numbers and times", () => {
    const first = foldWords(report("Lamp refused", "It said: the shelf o/shed#41 is held by t-4f2a since 2026-12-02T08:59:12.004Z"), [called("lamp.light", "refused", SHELF_STUCK), called("shelf.peek", "done", null)])
    const again = foldWords(report("The lamp will not light", "the shelf o/shed#97 is held by t-9c1e since 2026-12-02T11:02:40.000Z"), [called("lamp.light", "refused", SHELF_STUCK.replace("#41", "#97"))])
    expect([first, again]).toEqual(["call:lamp.light:the shelf o/shed## is held by # since #", "call:lamp.light:the shelf o/shed## is held by # since #"])
  })

  test("of two troubled calls the report quotes, the later one keys it, and a failed call counts as a refused one", () => {
    const calls = [called("lamp.light", "refused", "the wick is wet"), called("shelf.put", "failed", "the shelf is full"), called("lamp.light", "done", null)]
    expect(foldWords(report("Two things broke", "First the wick is wet, then the shelf is full."), calls)).toBe("call:shelf.put:the shelf is full")
  })

  test("a troubled call the report does not quote, a call that went well and no calls at all fold on the title, spacing and case aside", () => {
    const unquoted = foldWords(report("  The Lamp   will not light ", "Nothing happened."), [called("lamp.light", "refused", "the wick is wet")])
    const fine = foldWords(report("The lamp will not light", "done"), [called("lamp.light", "done", null), called("lamp.wait", "queued", "the oil")])
    expect([unquoted, fine, foldWords(report("The lamp will not light", "x"), [])]).toEqual(["words:the lamp will not light", "words:the lamp will not light", "words:the lamp will not light"])
  })

  test("a title differing by a number is another trouble: only exact repeats fold on words", () => {
    expect(foldWords(report("Lamp 2 will not light", "x"), [])).not.toBe(foldWords(report("Lamp 3 will not light", "x"), []))
  })

  test("a quoted line keys a fold only where the report holds it between word boundaries, never inside a longer word", () => {
    const calls = [called("lamp.light", "refused", "the wick is wet")]
    expect([foldWords(report("Wet", "it said the wick is wetter than before"), calls), foldWords(report("Wet", "it said: the wick is wet."), calls)]).toEqual(["words:wet", "call:lamp.light:the wick is wet"])
  })

  test("a quote that leaves out the refusal's last full stop still keys the fold", () => {
    expect(foldWords(report("Closed", "it said the pull request is closed"), [called("pr.view", "refused", "The pull request is closed.")])).toBe("call:pr.view:the pull request is closed")
  })

  test("a line masked down to # or to fewer than three words never keys a fold, so a 404 or a bare closed folds by its title", () => {
    const notFound = foldWords(report("Rows went missing", "it said 3 rows"), [called("gh.api", "failed", "404")])
    const closed = foldWords(report("The window shut", "the window closed at once"), [called("pr.view", "refused", "closed")])
    const short = foldWords(report("Denied", "it said permission denied"), [called("pr.view", "refused", "permission denied")])
    expect([notFound, closed, short]).toEqual(["words:rows went missing", "words:the window shut", "words:denied"])
  })
})

describe("foldOf, the key that crosses machines and reaches the board", () => {
  test("is a digest of the fold's words: the same for the same trouble, other for another, and holding none of the words", () => {
    const stuck = (shelf: number) => foldOf(report("Lamp refused", `It said: the shelf o/shed#${shelf} is held by t-4f2a`), [called("lamp.light", "refused", `the shelf o/shed#${shelf} is held by t-4f2a`)])
    const key = stuck(41)
    expect([key === stuck(97), key === foldOf(report("Lamp refused", "x"), []), /^[0-9a-f]{64}$/.test(key), key.includes("shelf")]).toEqual([true, false, true, false])
  })
})
