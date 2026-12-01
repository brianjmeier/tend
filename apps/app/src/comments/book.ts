import { useEffect, useState } from "react"

import type { Call } from "../../../../packages/client/src/index"
import { decodedOr, decodeWith, letter, list, nullable, shownRegions, struct, text, whole, type CommentAbout, type Letter, type TendyId, type WaitingCall } from "../../../../packages/protocol/src/index"
import type { Data } from "../../../../packages/view/src/index"
import { isAboutTendy } from "../../../../packages/view/src/waiting"
import type { Ids } from "../../../../packages/world/src/index"
import { readKept, writeKept } from "../composer/stash"
import { outcomeOf } from "../outcome"
import type { Place } from "../shell/tabs"

export type Draft = { readonly id: string; readonly tendy: TendyId; readonly about: CommentAbout; readonly body: string; readonly number: number | null }

export type Sending =
  | { readonly kind: "going"; readonly key: string }
  | { readonly kind: "refused"; readonly key: string; readonly why: string }
  | { readonly kind: "waits"; readonly key: string; readonly machine: string; readonly going: readonly string[] }

export type Unsent = { readonly tendy: TendyId; readonly about: CommentAbout; readonly words: string }

export type Book = {
  readonly drafts: readonly Draft[]
  readonly unsent: ReadonlyMap<string, Unsent>
  readonly sends: ReadonlyMap<TendyId, Sending>
}

export type Drafting = {
  readonly book: Book
  readonly add: (tendy: TendyId, about: CommentAbout, body: string, number: number | null) => void
  readonly reword: (draft: string, body: string) => void
  readonly remove: (draft: string) => void
  readonly keepUnsent: (spot: string, unsent: Unsent) => void
  readonly send: (tendy: TendyId) => void
  readonly sendOn: (about: CommentAbout) => void
  readonly retry: (tendy: TendyId, key: string) => void
}

const EMPTY: Book = { drafts: [], unsent: new Map(), sends: new Map() }

const NO_WAITING: readonly WaitingCall[] = []

const without = <K, V>(map: ReadonlyMap<K, V>, key: K): ReadonlyMap<K, V> => new Map([...map].filter(([held]) => held !== key))

const letterOf = (tendy: TendyId, drafts: readonly Draft[]): Letter => ({
  kind: "comments",
  to: tendy,
  comments: drafts.map((draft) => ({ about: draft.about, body: draft.body })),
})

export const sendsAbout = (waiting: readonly WaitingCall[], tendy: TendyId): readonly WaitingCall[] =>
  waiting.filter((call) => call.procedure === "comments.send" && isAboutTendy(call, tendy))

const sent = (book: Book, tendy: TendyId, going: readonly string[]): Book => ({ ...book, drafts: book.drafts.filter((draft) => !going.includes(draft.id)), sends: without(book.sends, tendy) })

const settledBy = (book: Book, waiting: readonly WaitingCall[]): Book =>
  [...book.sends].reduce((was, [tendy, sending]) => {
    if (sending.kind !== "waits") return was
    const sends = sendsAbout(waiting, tendy)
    if (sends.some((one) => one.refused === null)) return was
    const refused = sends.flatMap((one) => (one.refused === null ? [] : [one.refused]))[0]
    if (refused === undefined) return sent(was, tendy, sending.going)
    return { ...was, sends: new Map(was.sends).set(tendy, { kind: "refused", key: sending.key, why: refused.why }) }
  }, book)

type Before = { readonly id: string; readonly letter: Letter }

type Kept = Before & { readonly number: number | null }

const KEPT_BEFORE = list(struct<Before>({ id: text, letter }))

const KEPT = list(struct<Kept>({ id: text, letter, number: nullable(whole) }))

const spotPageOf = (kept: Before): string | null => {
  const about = kept.letter.comments[0]?.about
  return about !== undefined && about.kind === "page" && about.on.kind === "spot" ? JSON.stringify([kept.letter.to, about.page]) : null
}

const numberedOnce = (before: readonly Before[]): readonly Kept[] =>
  before.map((kept, at) => {
    const page = spotPageOf(kept)
    return { ...kept, number: page === null ? null : before.slice(0, at + 1).filter((one) => spotPageOf(one) === page).length }
  })

type KeptUnsent = { readonly spot: string; readonly letter: Letter }

type KeptBook = { readonly drafts: readonly Kept[]; readonly unsent: readonly KeptUnsent[] }

const KEPT_BOOK = struct<KeptBook>({ drafts: KEPT, unsent: list(struct<KeptUnsent>({ spot: text, letter })) })

const keptBookOf = (raw: unknown): KeptBook => {
  const book = decodeWith(KEPT_BOOK, raw)
  if (book.kind === "decoded") return book.value
  const read = decodeWith(KEPT, raw)
  return { drafts: read.kind === "decoded" ? read.value : numberedOnce(decodedOr(KEPT_BEFORE, raw, [])), unsent: [] }
}

const keptBook = (place: Place): Book => {
  const kept = keptBookOf(readKept(place))
  const drafts = kept.drafts.flatMap((one) => one.letter.comments.map((comment) => ({ id: one.id, tendy: one.letter.to, about: comment.about, body: comment.body, number: one.number })))
  const unsent = kept.unsent.flatMap((one) => one.letter.comments.map((comment) => [one.spot, { tendy: one.letter.to, about: comment.about, words: comment.body }] as const))
  return { ...EMPTY, drafts, unsent: new Map(unsent) }
}

const keptOf = (book: Book): KeptBook => ({
  drafts: book.drafts.filter((draft) => book.sends.get(draft.tendy)?.kind !== "going" && book.sends.get(draft.tendy)?.kind !== "waits").map((draft) => ({ id: draft.id, letter: letterOf(draft.tendy, [draft]), number: draft.number })),
  unsent: [...book.unsent].map(([spot, unsent]) => ({ spot, letter: { kind: "comments", to: unsent.tendy, comments: [{ about: unsent.about, body: unsent.words }] } })),
})

export const sameAbout = (one: CommentAbout, other: CommentAbout): boolean => JSON.stringify(one) === JSON.stringify(other)

export const standsIn = (data: Data, draft: { readonly tendy: TendyId; readonly about: CommentAbout }): boolean => {
  const about = draft.about
  const tendy = data.tendies.find((one) => one.id === draft.tendy)
  if (tendy === undefined) return false
  if (about.kind === "page") return data.drawn.some((one) => one.by === draft.tendy && one.view.kind === "page" && one.view.page === about.page)
  if (about.kind === "region") return shownRegions(tendy.board).some((region) => region.id === about.region)
  if (about.kind === "ask") return data.asks.some((one) => one.id === about.ask)
  return true
}

const tendyIn = (data: Data, tendy: TendyId): boolean => data.tendies.some((one) => one.id === tendy)

const standing = (book: Book, data: Data): Book => {
  const drafts = book.drafts.filter((draft) => tendyIn(data, draft.tendy))
  const kept = [...book.unsent].filter(([, one]) => tendyIn(data, one.tendy))
  const unsent = kept.filter(([, one]) => standsIn(data, one))
  const left = kept.filter(([, one]) => !standsIn(data, one)).map(([spot, one]): Draft => ({ id: `unsent ${spot}`, tendy: one.tendy, about: one.about, body: one.words, number: null }))
  return drafts.length === book.drafts.length && unsent.length === book.unsent.size ? book : { ...book, drafts: [...drafts, ...left], unsent: new Map(unsent) }
}

export const useDrafting = (call: Call, ids: Ids, data: Data | null, place: Place): Drafting => {
  const [book, setBook] = useState<Book>(() => keptBook(place))
  const waiting = data === null ? NO_WAITING : data.waiting
  useEffect(() => setBook((was) => settledBy(was, waiting)), [waiting])
  useEffect(() => {
    if (data !== null) setBook((was) => standing(was, data))
  }, [data])
  useEffect(() => writeKept(place, keptOf(book)), [place, book])
  const deliver = (tendy: TendyId, key: string, drafts: readonly Draft[]): void => {
    const going = drafts.map((draft) => draft.id)
    setBook((was) => ({ ...was, sends: new Map(was.sends).set(tendy, { kind: "going", key }) }))
    void call("comments.send", { letter: letterOf(tendy, drafts), key }).then((called) => {
      const outcome = outcomeOf(called)
      setBook((was) => {
        if (outcome.kind === "waits") return { ...was, sends: new Map(was.sends).set(tendy, { kind: "waits", key, machine: outcome.machine, going }) }
        if (outcome.kind === "refused") return { ...was, sends: new Map(was.sends).set(tendy, { kind: "refused", key, why: outcome.why }) }
        return sent(was, tendy, going)
      })
    })
  }
  return {
    book,
    add: (tendy, about, body, number) => {
      const id = ids.mint()
      setBook((was) => ({ ...was, drafts: [...was.drafts, { id, tendy, about, body, number }] }))
    },
    reword: (id, body) => setBook((was) => ({ ...was, drafts: was.drafts.map((draft) => (draft.id === id ? { ...draft, body } : draft)) })),
    remove: (id) =>
      setBook((was) => {
        const drafts = was.drafts.filter((draft) => draft.id !== id)
        const settled = [...was.sends].filter(([tendy, sending]) => sending.kind !== "refused" || drafts.some((draft) => draft.tendy === tendy))
        return { ...was, drafts, sends: new Map(settled) }
      }),
    keepUnsent: (spot, unsent) => setBook((was) => ({ ...was, unsent: unsent.words === "" ? without(was.unsent, spot) : new Map(was.unsent).set(spot, unsent) })),
    send: (tendy) => deliver(tendy, ids.mint(), book.drafts.filter((draft) => draft.tendy === tendy)),
    sendOn: (about) => {
      const typed = [...book.unsent].filter(([, one]) => sameAbout(one.about, about))
      const made = typed.map(([, one]): Draft => ({ id: ids.mint(), tendy: one.tendy, about: one.about, body: one.words, number: null }))
      const on = [...book.drafts.filter((draft) => sameAbout(draft.about, about)), ...made]
      setBook((was) => ({ ...was, drafts: [...was.drafts, ...made], unsent: new Map([...was.unsent].filter(([spot]) => !typed.some(([held]) => held === spot))) }))
      new Set(on.map((draft) => draft.tendy)).forEach((tendy) => deliver(tendy, ids.mint(), on.filter((draft) => draft.tendy === tendy)))
    },
    retry: (tendy, key) => deliver(tendy, key, book.drafts.filter((draft) => draft.tendy === tendy)),
  }
}
