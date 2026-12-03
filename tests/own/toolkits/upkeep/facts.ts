import { decodeWith, struct, text, words, type Json, type Store } from "tend"

export type Fact = { readonly kind: "ticket"; readonly path: string } | { readonly kind: "dropped"; readonly why: string }

export type Kept = { readonly key: string; readonly fact: Fact }

const FACT = "trouble:"

const ticketFact = struct<Extract<Fact, { readonly kind: "ticket" }>>({ kind: words(["ticket"]), path: text })

const droppedFact = struct<Extract<Fact, { readonly kind: "dropped" }>>({ kind: words(["dropped"]), why: text })

const factOf = (stored: Json | null): Fact | null => {
  const linked = decodeWith(ticketFact, stored)
  if (linked.kind === "decoded") return linked.value
  const dropped = decodeWith(droppedFact, stored)
  return dropped.kind === "decoded" ? dropped.value : null
}

const storedAt = (key: string): string => `${FACT}${key}`

export const keptAll = async (store: Store): Promise<readonly Kept[]> => {
  const keys = (await store.keys()).flatMap((stored) => (stored.startsWith(FACT) ? [stored.slice(FACT.length)] : []))
  const read = await Promise.all(keys.map(async (key) => ({ key, fact: factOf(await store.get(storedAt(key))) })))
  return read.flatMap(({ key, fact }) => (fact === null ? [] : [{ key, fact }]))
}

export type Changed = { readonly kind: "changed" } | { readonly kind: "kept" } | { readonly kind: "linked elsewhere"; readonly path: string } | { readonly kind: "closed" }

type Change = { readonly kind: "set"; readonly fact: Fact } | { readonly kind: "keep" } | { readonly kind: "linked elsewhere"; readonly path: string }

const changedOn = async (store: Store, key: string, change: (now: Fact | null) => Change): Promise<Changed> => {
  const out: { changed: Changed } = { changed: { kind: "kept" } }
  const written = await store.update(storedAt(key), (stored) => {
    const decided = change(factOf(stored))
    if (decided.kind !== "set") {
      out.changed = decided.kind === "keep" ? { kind: "kept" } : decided
      return stored
    }
    out.changed = { kind: "changed" }
    return decided.fact
  })
  return written.kind === "closed" ? { kind: "closed" } : out.changed
}

const ticketOf = (now: Fact | null): string | null => (now !== null && now.kind === "ticket" ? now.path : null)

export const link = (store: Store, key: string, path: string, closed: ReadonlySet<string>): Promise<Changed> =>
  changedOn(store, key, (now) => {
    const linked = ticketOf(now)
    if (linked === path) return { kind: "keep" }
    return linked === null || closed.has(linked) ? { kind: "set", fact: { kind: "ticket", path } } : { kind: "linked elsewhere", path: linked }
  })

export const drop = (store: Store, key: string, why: string): Promise<Changed> =>
  changedOn(store, key, (now) => {
    const linked = ticketOf(now)
    return linked === null ? { kind: "set", fact: { kind: "dropped", why } } : { kind: "linked elsewhere", path: linked }
  })

export const moved = (store: Store, key: string, from: string, into: string): Promise<Changed> =>
  changedOn(store, key, (now) => (ticketOf(now) === from ? { kind: "set", fact: { kind: "ticket", path: into } } : { kind: "keep" }))
