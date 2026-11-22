import { describe, expect, test } from "bun:test"
import type { Json, Store } from "tend"

import { HEAD, OLD_HEAD } from "../github/fixtures"
import { EMPTY, readRecord } from "./record"
import { keepVerdict } from "./verdicts"

const ONE = { owner: "o", repo: "r", number: 1 }

const memory = (): { readonly store: Store } => {
  const values = new Map<string, Json>()
  const written = { kind: "written" } as const
  return {
    store: {
      get: async (key) => values.get(key) ?? null,
      put: async (key, value) => {
        values.set(key, value)
        return written
      },
      remove: async (key) => {
        values.delete(key)
        return written
      },
      keys: async () => [...values.keys()],
      update: async (key, move) => {
        const next = move(values.get(key) ?? null)
        if (next === null) values.delete(key)
        else values.set(key, next)
        return written
      },
    },
  }
}

const reading = (changes: { readonly [field: string]: string | number }) => ({ finding: "thread:T1", head: HEAD, verdict: "needs-change", why: "the loop never ends", by: "tendy:t-reader", at: 5, ...changes }) as const

const verdictsOf = async (held: ReturnType<typeof memory>) => {
  const read = await readRecord(held, ONE)
  return read.kind === "kept" ? read.record.verdicts : read.why
}

describe("a verdict on a finding, kept on its pull request's record", () => {
  test("is kept with the finding it judges, the head it was judged at, its words, who judged it and when", async () => {
    const held = memory()
    const kept = await keepVerdict(held, ONE, reading({}))
    expect(kept.kind).toBe("done")
    expect(await verdictsOf(held)).toEqual([{ finding: "thread:T1", head: HEAD, verdict: "needs-change", why: "the loop never ends", by: "tendy:t-reader", at: 5 }])
  })

  test("a second verdict on the same finding at the same head replaces the first, and one on another finding sits beside it", async () => {
    const held = memory()
    await keepVerdict(held, ONE, reading({}))
    await keepVerdict(held, ONE, reading({ finding: "comment:C1", verdict: "needs-answer" }))
    await keepVerdict(held, ONE, reading({ verdict: "nothing", why: "it was answered in the thread" }))
    expect(((await verdictsOf(held)) as readonly { readonly finding: string; readonly verdict: string }[]).map((one) => [one.finding, one.verdict])).toEqual([["comment:C1", "needs-answer"], ["thread:T1", "nothing"]])
  })

  test("a verdict at a new head lets go of those judged at older heads, which count no longer", async () => {
    const held = memory()
    await keepVerdict(held, ONE, reading({ head: OLD_HEAD }))
    await keepVerdict(held, ONE, reading({ finding: "comment:C1" }))
    expect(((await verdictsOf(held)) as readonly { readonly finding: string; readonly head: string }[]).map((one) => [one.finding, one.head])).toEqual([["comment:C1", HEAD]])
  })

  test("a verdict outside needs-change, needs-answer and nothing, words that are blank or run over a line, a finding pr.owes does not name and a blank head are refused, and nothing is kept", async () => {
    const held = memory()
    const refused = await Promise.all(
      [reading({ verdict: "maybe" }), reading({ why: "  " }), reading({ why: "one\ntwo" }), reading({ finding: "ci:abc" }), reading({ finding: "thread:" }), reading({ head: "" })].map(async (one) => {
        const kept = await keepVerdict(held, ONE, one)
        return kept.kind === "refused" ? [kept.refusing, kept.why] : kept.kind
      }),
    )
    expect(refused).toEqual([
      ["invalid", "a verdict is needs-change, needs-answer or nothing, not \"maybe\""],
      ["invalid", "a verdict says why in one sentence on one line"],
      ["invalid", "a verdict says why in one sentence on one line"],
      ["invalid", "a verdict judges one finding as pr.owes names it, comment-review:, comment: or thread: and its id, not \"ci:abc\""],
      ["invalid", "a verdict judges one finding as pr.owes names it, comment-review:, comment: or thread: and its id, not \"thread:\""],
      ["invalid", "a verdict names the head it was judged at"],
    ])
    expect(await readRecord(held, ONE)).toEqual({ kind: "kept", record: EMPTY })
  })
})
