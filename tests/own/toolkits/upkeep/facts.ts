import { decodeWith, struct, text, words, type Json, type Store } from "tend"

export type Fact = { readonly kind: "ticket"; readonly path: string } | { readonly kind: "dropped"; readonly why: string }

export type Part = { readonly key: string; readonly machine: string }

export type Kept = Part & { readonly fact: Fact }

const FACT = "trouble:"

const ticketFact = struct<Extract<Fact, { readonly kind: "ticket" }>>({ kind: words(["ticket"]), path: text })

const droppedFact = struct<Extract<Fact, { readonly kind: "dropped" }>>({ kind: words(["dropped"]), why: text })

const factOf = (stored: Json | null): Fact | null => {
  const linked = decodeWith(ticketFact, stored)
  if (linked.kind === "decoded") return linked.value
  const dropped = decodeWith(droppedFact, stored)
  return dropped.kind === "decoded" ? dropped.value : null
}

const keyOf = (part: Part): string => `${FACT}${part.key}:${part.machine}`

const partOf = (stored: string): Part | null => {
  if (!stored.startsWith(FACT)) return null
  const rest = stored.slice(FACT.length)
  const cut = rest.indexOf(":")
  return cut === -1 ? null : { key: rest.slice(0, cut), machine: rest.slice(cut + 1) }
}

export const keptAll = async (store: Store): Promise<readonly Kept[]> => {
  const parts = (await store.keys()).flatMap((stored) => {
    const part = partOf(stored)
    return part === null ? [] : [{ stored, part }]
  })
  const read = await Promise.all(parts.map(async ({ stored, part }) => ({ part, fact: factOf(await store.get(stored)) })))
  return read.flatMap(({ part, fact }) => (fact === null ? [] : [{ ...part, fact }]))
}

export type Changed = { readonly kind: "changed" } | { readonly kind: "kept" } | { readonly kind: "linked elsewhere"; readonly path: string } | { readonly kind: "closed" }

type Change = { readonly kind: "set"; readonly fact: Fact } | { readonly kind: "keep" } | { readonly kind: "linked elsewhere"; readonly path: string }

const changedOn = async (store: Store, part: Part, change: (now: Fact | null) => Change): Promise<Changed> => {
  const out: { changed: Changed } = { changed: { kind: "kept" } }
  const written = await store.update(keyOf(part), (stored) => {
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

export const link = (store: Store, part: Part, path: string): Promise<Changed> =>
  changedOn(store, part, (now) => {
    const linked = ticketOf(now)
    if (linked === path) return { kind: "keep" }
    return linked === null ? { kind: "set", fact: { kind: "ticket", path } } : { kind: "linked elsewhere", path: linked }
  })

export const drop = (store: Store, part: Part, why: string): Promise<Changed> =>
  changedOn(store, part, (now) => {
    const linked = ticketOf(now)
    return linked === null ? { kind: "set", fact: { kind: "dropped", why } } : { kind: "linked elsewhere", path: linked }
  })

export const moved = (store: Store, part: Part, from: string, into: string): Promise<Changed> =>
  changedOn(store, part, (now) => (ticketOf(now) === from ? { kind: "set", fact: { kind: "ticket", path: into } } : { kind: "keep" }))
