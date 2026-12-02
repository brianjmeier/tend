import { describe, expect, test } from "bun:test"
import type { Json, Store } from "tend"

import { change, decodeRecord, EMPTY, keyOf, readRecord } from "./record"

const ONE = { owner: "Acme", repo: "Kettle", number: 7 }

const KEY = "pr:acme/kettle#7"

const storeHolding = (kept: Json | null): { readonly store: Store; readonly now: () => Json | null } => {
  const values = new Map<string, Json>(kept === null ? [] : [[KEY, kept]])
  const written = { kind: "written" } as const
  return {
    now: () => values.get(KEY) ?? null,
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

describe("the record pr keeps per pull request", () => {
  test("lives under one key per pull request, owner and repository lower-cased", () => {
    expect(keyOf(ONE)).toBe(KEY)
  })

  test("nothing kept reads as the empty record", async () => {
    expect(await readRecord(storeHolding(null), ONE)).toEqual({ kind: "kept", record: EMPTY })
  })

  test("a record with a field this version does not know reads as refused, never with the field dropped", async () => {
    const newer = { ...EMPTY, lanes: [{ kind: "fast" }] }
    const read = decodeRecord(KEY, newer)
    expect(read.kind).toBe("refused")
    expect(read.kind === "refused" ? read.why : "").toContain("does not read as this version's record")
  })

  test("a record missing a field this version keeps reads as refused, never with the field made up", () => {
    const { held: _held, ...short } = EMPTY
    expect(decodeRecord(KEY, short).kind).toBe("refused")
  })

  test("a record as the build before verdicts wrote it, with no verdicts, refused nudge or bar, reads as one with none of them", () => {
    const earlier = { claim: { tendy: "t-x", until: 9 }, progress: [], rules: null, gates: [{ name: "preview", check: "deploy", by: "person", at: 3 }], held: null, nudged: "abc1234" }
    expect(decodeRecord(KEY, earlier) as unknown).toEqual({ kind: "kept", record: { ...earlier, nudgeRefused: null, verdicts: [], bar: null, waits: [], holding: null, asked: null, seen: null } })
  })

  test("a record as main kept it before the review bot's asks reads as one where no ask is claimed", () => {
    const kept = Object.fromEntries(Object.entries({ ...EMPTY, nudged: "abc1234" }).filter(([field]) => field !== "asked"))
    expect(decodeRecord(KEY, kept) as unknown).toEqual({ kind: "kept", record: { ...kept, asked: null } })
  })

  test("a record kept before the head's first look was kept reads as one with no head seen, so comments count from the head's commit time", () => {
    const kept = Object.fromEntries(Object.entries({ ...EMPTY, asked: "abc1234#1" }).filter(([field]) => field !== "seen"))
    expect(decodeRecord(KEY, kept) as unknown).toEqual({ kind: "kept", record: { ...kept, seen: null } })
  })

  test("a record as main kept it before holders, with every field but holding, reads as held by nobody and in no garden", () => {
    const { holding: _holding, ...kept } = { ...EMPTY, nudged: "abc1234", bar: { head: "abc1234", title: "Kettle" } }
    expect(decodeRecord(KEY, kept)).toEqual({ kind: "kept", record: { ...kept, holding: null } })
  })

  test("a holding is kept with the pull request, the garden, who holds it, who held it last, whether it is left alone and the Fixers started for it in a row and the branch its worktree went onto", () => {
    const holding = { pull: { owner: "Acme", repo: "Kettle", number: 7 }, garden: "t-home", tendy: null, was: "t-x", left: { why: "you ended sorrel, which held it", owes: null }, fixers: { owing: "ci:abc", count: 2 }, branch: "robin/kettle" }
    expect(decodeRecord(KEY, { ...EMPTY, holding })).toEqual({ kind: "kept", record: { ...EMPTY, holding } })
  })

  test("a holding kept before pull requests could be left alone reads as not left, with no Fixers counted and no branch", () => {
    const holding = { pull: { owner: "Acme", repo: "Kettle", number: 7 }, garden: "t-home", tendy: null, was: "t-x" }
    expect(decodeRecord(KEY, { ...EMPTY, holding })).toEqual({ kind: "kept", record: { ...EMPTY, holding: { ...holding, left: null, fixers: null, branch: null } } })
  })

  test("a record with a rule of a kind this version does not know reads as refused", () => {
    const rules = { rules: [{ rule: { kind: "someday" }, by: "person", at: 1 }], proofs: [], unmet: [], judgedAt: null, drafted: false, requeue: false, merged: [], noted: null }
    expect(decodeRecord(KEY, { ...EMPTY, rules }).kind).toBe("refused")
    expect(decodeRecord(KEY, { ...EMPTY, rules: { ...rules, rules: [{ rule: { kind: "preview" }, by: "person", at: 1 }] } }).kind).toBe("kept")
  })

  test("a change to a record it cannot read is refused and leaves the record as it was", async () => {
    const newer = { ...EMPTY, lanes: [{ kind: "fast" }] }
    const held = storeHolding(newer)
    const changed = await change(held, ONE, (record) => ({ record: { ...record, claim: { tendy: "t-x", until: 1 } }, value: null }))
    expect(changed.kind).toBe("refused")
    expect(held.now()).toEqual(newer)
  })

  test("a change keeps the fields it does not touch, and an emptied record is removed", async () => {
    const held = storeHolding({ ...EMPTY, claim: { tendy: "t-x", until: 9 }, progress: [{ by: "tendy:t-x", comment: 4, seed: 1, edits: 2, lines: ["one"] }] })
    await change(held, ONE, (record) => ({ record: { ...record, claim: null }, value: null }))
    expect(held.now()).toEqual({ ...EMPTY, progress: [{ by: "tendy:t-x", comment: 4, seed: 1, edits: 2, lines: ["one"] }] })
    await change(held, ONE, (record) => ({ record: { ...record, progress: [] }, value: null }))
    expect(held.now()).toBeNull()
  })
})
