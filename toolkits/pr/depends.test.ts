import { describe, expect, test } from "bun:test"
import type { Json, Store, Written } from "tend"

import type { Setting } from "./blocks"
import { commitWaits, waitsIn } from "./depends"
import { blocksEdited } from "./landing"
import { unedgeIn } from "./train"
import { EMPTY, keyOf, NOT_BLOCKED } from "./record"

const memory = (seed: { readonly [key: string]: Json }): { readonly tend: { readonly store: Store }; readonly values: Map<string, Json>; readonly commits: () => number } => {
  const values = new Map<string, Json>(Object.entries(seed))
  const written: Written = { kind: "written" }
  let commits = 0
  const store: Store = {
    get: async (key) => values.get(key) ?? null,
    put: async (key, value) => (values.set(key, value), written),
    remove: async (key) => (values.delete(key), written),
    keys: async () => [...values.keys()].sort(),
    update: async (key, change) => {
      const next = change(values.get(key) ?? null)
      if (next === null) values.delete(key)
      else values.set(key, next)
      return written
    },
    transact: async (change) => {
      for (const [key, next] of change({ get: (key) => values.get(key) ?? null, keys: () => [...values.keys()].sort() })) {
        if (next === null) values.delete(key)
        else values.set(key, next)
      }
      commits += 1
      return written
    },
  }
  return { tend: { store }, values, commits: () => commits }
}

const R1 = { owner: "o", repo: "r", number: 1 }
const R2 = { owner: "o", repo: "r", number: 2 }
const S1 = { owner: "o", repo: "s", number: 1 }

const FERN: Setting = { by: "tendy:t-fern", person: false, started: [], at: 20, names: (hand) => hand, live: () => true }

const waitingOn = (pr: number, extra: { readonly [field: string]: Json }): Json => ({ ...EMPTY, blocked: { ...NOT_BLOCKED, blocks: [{ block: { kind: "pr", pr }, by: "tendy:t-fern", at: 10, ...extra }], unmet: [{ kind: "pr", pr }] } }) as unknown as Json

describe("the waits a commit sees", () => {
  test("waits of another repository with the same numbers never join this repository's graph", async () => {
    const { tend } = memory({ [keyOf(R2)]: waitingOn(1, { reason: "set" }), [keyOf(S1)]: waitingOn(2, { reason: "set" }) })
    const seen: string[] = []
    await commitWaits(tend, R1, (repo) => {
      seen.push(...waitsIn(repo).map((one) => `${one.waits.repo}#${one.waits.number}→${one.on.repo}#${one.on.number}`))
      return { kind: "refused", refusing: "invalid", why: "only looking" }
    })
    expect(seen).toEqual(["r#2→r#1"])
  })

  test("a record of this repository that does not read stops a new wait between pull requests, and the record is left as it was", async () => {
    const { tend, values } = memory({ [keyOf(R2)]: { garbled: true } })
    const answer = await commitWaits(tend, R1, (repo) => blocksEdited(repo, R1, { kind: "add", block: { kind: "pr", pr: 3 } }, FERN))
    expect([answer.kind, values.get(keyOf(R2)), values.has(keyOf(R1))]).toEqual(["refused", { garbled: true }, false])
  })

  test("a train that does not read leaves a hand-set wait free to lift, refuses lifting one a train draws, and is left as it was", async () => {
    const { tend, values } = memory({ "train:g": { edges: "garbled" }, [keyOf(R2)]: waitingOn(1, { reason: "set" }), [keyOf(R1)]: waitingOn(3, { reason: "drawn" }) })
    const handSet = await commitWaits(tend, R2, (repo) => blocksEdited(repo, R2, { kind: "remove", block: { kind: "pr", pr: 1 } }, FERN))
    const drawn = await commitWaits(tend, R1, (repo) => blocksEdited(repo, R1, { kind: "remove", block: { kind: "pr", pr: 3 } }, FERN))
    expect([handSet.kind, drawn.kind, values.get("train:g")]).toEqual(["committed", "refused", { edges: "garbled" }])
  })
})

describe("waits kept by older versions beside this one's", () => {
  const R3 = { owner: "o", repo: "r", number: 3 }
  const current = (pr: number): Json => ({ ...EMPTY, blocked: { ...NOT_BLOCKED, blocks: [{ block: { kind: "pr", pr }, reasons: [{ kind: "hand", by: "person", at: 5 }] }], unmet: [{ kind: "pr", pr }] } }) as unknown as Json

  test("a 0.0.7 wait, one of this branch and one of this version in one repository read together: an unrelated wait is added, and a loop through the old one is still refused", async () => {
    const { tend } = memory({ [keyOf(R1)]: waitingOn(2, {}), [keyOf(R2)]: waitingOn(3, { reason: "drawn" }), [keyOf(S1)]: current(9) })
    const unrelated = await commitWaits(tend, R3, (repo) => blocksEdited(repo, R3, { kind: "add", block: { kind: "pr", pr: 9 } }, FERN))
    const loop = await commitWaits(tend, R3, (repo) => blocksEdited(repo, R3, { kind: "add", block: { kind: "pr", pr: 1 } }, FERN))
    expect([unrelated.kind, loop.kind === "refused" ? loop.why : loop.kind]).toEqual(["committed", "o/r#3 cannot wait for o/r#1: o/r#1 waits for o/r#2, which waits for o/r#3, so that would close a loop"])
  })

  test("a 0.0.7 wait is lifted by its author and stays for another Tendy, saying who set it before Tend recorded why", async () => {
    const { tend } = memory({ [keyOf(R1)]: waitingOn(2, {}) })
    const moss = await commitWaits(tend, R1, (repo) => blocksEdited(repo, R1, { kind: "remove", block: { kind: "pr", pr: 2 } }, { ...FERN, by: "tendy:t-moss" }))
    const fern = await commitWaits(tend, R1, (repo) => blocksEdited(repo, R1, { kind: "remove", block: { kind: "pr", pr: 2 } }, FERN))
    expect([moss.kind === "refused" ? moss.why : moss.kind, fern.kind]).toEqual(['only the person, whoever set it or the Tendy that started its setter removes "#2"; tendy:t-fern set it before Tend recorded why: keep it, or ask the person', "committed"])
  })
})

describe("a 0.0.7 wait a train arrow also draws", () => {
  const edge = { from: R1, to: R2, kind: "after", steps: [], by: "tendy:t-fern", at: 15 }
  const seeded = () => memory({ [keyOf(R2)]: waitingOn(1, {}), "train:g": { members: [], edges: [edge] } as unknown as Json })
  const reasonsOf = (values: Map<string, Json>): Json => ((values.get(keyOf(R2)) as { readonly blocked: { readonly blocks: readonly { readonly reasons: Json }[] } } | undefined)?.blocked.blocks.map((one) => one.reasons) ?? []) as Json

  test("its author's pr.unblock lifts only the earlier reason: the arrow still holds it, and the answer says so", async () => {
    const { tend, values } = seeded()
    const fern = await commitWaits(tend, R2, (repo) => blocksEdited(repo, R2, { kind: "remove", block: { kind: "pr", pr: 1 } }, FERN))
    expect([fern.kind === "committed" ? fern.value : fern.why, reasonsOf(values), (values.get("train:g") as { readonly edges: Json }).edges]).toEqual([
      "o/r#2 still waits for #1: tendy:t-fern drew it on the merge train",
      [[{ kind: "train", by: "tendy:t-fern", at: 15 }]],
      [edge],
    ])
  })

  test("taking the arrow off leaves the earlier reason, and the answer says the pull request still waits and who holds it", async () => {
    const { tend, values } = seeded()
    const fern = await commitWaits(tend, R2, (repo) => unedgeIn(repo, "train:g", R1, R2, { speaksFor: (by) => by === "tendy:t-fern", names: (hand) => hand }))
    expect([fern.kind === "committed" ? fern.value : fern.why, values.get(keyOf(R2)), values.has("train:g")]).toEqual([["o/r#2 still waits for #1: tendy:t-fern set it before Tend recorded why"], waitingOn(1, {}), false])
  })

  test("the person's pr.unblock lifts every reason and takes the arrow off with them", async () => {
    const { tend, values } = seeded()
    const person = await commitWaits(tend, R2, (repo) => blocksEdited(repo, R2, { kind: "remove", block: { kind: "pr", pr: 1 } }, { ...FERN, by: "person", person: true }))
    expect([person.kind, reasonsOf(values), values.has("train:g")]).toEqual(["committed", [], false])
  })
})
