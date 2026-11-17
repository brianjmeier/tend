import { useState } from "react"

import type { Call } from "../../../../packages/client/src/index"
import type { Letter, On, PageId, TendyId } from "../../../../packages/protocol/src/index"
import type { Ids } from "../../../../packages/world/src/index"
import { outcomeOf } from "../outcome"

export type Draft = { readonly id: string; readonly tendy: TendyId; readonly page: PageId; readonly on: On; readonly body: string }

export type Sending = { readonly kind: "going"; readonly key: string } | { readonly kind: "refused"; readonly key: string; readonly why: string }

export type Book = {
  readonly drafts: readonly Draft[]
  readonly unsent: ReadonlyMap<string, string>
  readonly sends: ReadonlyMap<TendyId, Sending>
}

export type Drafting = {
  readonly book: Book
  readonly add: (tendy: TendyId, page: PageId, on: On, body: string) => void
  readonly reword: (draft: string, body: string) => void
  readonly remove: (draft: string) => void
  readonly keepUnsent: (spot: string, words: string) => void
  readonly send: (tendy: TendyId) => void
  readonly retry: (tendy: TendyId, key: string) => void
}

const EMPTY: Book = { drafts: [], unsent: new Map(), sends: new Map() }

const without = <K, V>(map: ReadonlyMap<K, V>, key: K): ReadonlyMap<K, V> => new Map([...map].filter(([held]) => held !== key))

const letterOf = (tendy: TendyId, drafts: readonly Draft[]): Letter => ({
  kind: "comments",
  to: tendy,
  comments: drafts.map((draft) => ({ page: draft.page, on: draft.on, body: draft.body, mark: null })),
})

export const useDrafting = (call: Call, ids: Ids): Drafting => {
  const [book, setBook] = useState<Book>(EMPTY)
  const deliver = (tendy: TendyId, key: string): void => {
    const drafts = book.drafts.filter((draft) => draft.tendy === tendy)
    const going = drafts.map((draft) => draft.id)
    setBook((was) => ({ ...was, sends: new Map(was.sends).set(tendy, { kind: "going", key }) }))
    void call("comments.send", { letter: letterOf(tendy, drafts), key }).then((called) => {
      const outcome = outcomeOf(called)
      const why = outcome.kind === "answer" ? null : outcome.why
      setBook((was) => {
        if (why !== null) return { ...was, sends: new Map(was.sends).set(tendy, { kind: "refused", key, why }) }
        return { ...was, drafts: was.drafts.filter((draft) => !going.includes(draft.id)), sends: without(was.sends, tendy) }
      })
    })
  }
  return {
    book,
    add: (tendy, page, on, body) => {
      const id = ids.mint()
      setBook((was) => ({ ...was, drafts: [...was.drafts, { id, tendy, page, on, body }] }))
    },
    reword: (id, body) => setBook((was) => ({ ...was, drafts: was.drafts.map((draft) => (draft.id === id ? { ...draft, body } : draft)) })),
    remove: (id) =>
      setBook((was) => {
        const drafts = was.drafts.filter((draft) => draft.id !== id)
        const settled = [...was.sends].filter(([tendy, sending]) => sending.kind === "going" || drafts.some((draft) => draft.tendy === tendy))
        return { ...was, drafts, sends: new Map(settled) }
      }),
    keepUnsent: (spot, words) => setBook((was) => ({ ...was, unsent: new Map(was.unsent).set(spot, words) })),
    send: (tendy) => deliver(tendy, ids.mint()),
    retry: deliver,
  }
}
