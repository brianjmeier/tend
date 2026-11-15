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
    const newer = { claim: null, progress: [], rules: [{ kind: "preview" }] }
    const read = decodeRecord(KEY, newer)
    expect(read.kind).toBe("refused")
    expect(read.kind === "refused" ? read.why : "").toContain("does not read as this version's record")
  })

  test("a change to a record it cannot read is refused and leaves the record as it was", async () => {
    const newer = { claim: null, progress: [], rules: [{ kind: "preview" }] }
    const held = storeHolding(newer)
    const changed = await change(held, ONE, (record) => ({ record: { ...record, claim: { tendy: "t-x", until: 1 } }, value: null }))
    expect(changed.kind).toBe("refused")
    expect(held.now()).toEqual(newer)
  })

  test("a change keeps the fields it does not touch, and an emptied record is removed", async () => {
    const held = storeHolding({ claim: { tendy: "t-x", until: 9 }, progress: [{ by: "tendy:t-x", comment: 4, seed: 1, edits: 2, lines: ["one"] }] })
    await change(held, ONE, (record) => ({ record: { ...record, claim: null }, value: null }))
    expect(held.now()).toEqual({ claim: null, progress: [{ by: "tendy:t-x", comment: 4, seed: 1, edits: 2, lines: ["one"] }] })
    await change(held, ONE, (record) => ({ record: { ...record, progress: [] }, value: null }))
    expect(held.now()).toBeNull()
  })
})
