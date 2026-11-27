import { createContext, useContext, type ReactNode } from "react"

import type { Subject, TendyId } from "../../../../packages/protocol/src/index"
import { askViewOf, askWhoOf } from "../../../../packages/view/src/asks"
import { fillBoard } from "../../../../packages/view/src/fill"
import { HOME_NAME, type Acts, type AskView, type AskWho, type Board, type BoardRegion, type Data, type Tendy } from "../../../../packages/view/src/index"

export type Live = { readonly data: Data; readonly now: number; readonly here: TendyId; readonly act: Acts }

const LiveContext = createContext<Live | null>(null)

export function LiveData({ live, children }: { readonly live: Live; readonly children: ReactNode }) {
  return <LiveContext.Provider value={live}>{children}</LiveContext.Provider>
}

export const NO_LIVE_DATA = "Nothing live reaches this part here."

export type Missing = { readonly words: string; readonly id: string | null }

export function Unread({ missing }: { readonly missing: Missing }) {
  return (
    <p data-unread="" className="m-0 text-meta text-muted">
      <span>{missing.words}</span>
      {missing.id === null ? null : (
        <>
          {" "}
          <code className="rounded-chip bg-paper-deep px-1 font-mono text-fact text-muted">{missing.id}</code>
        </>
      )}
    </p>
  )
}

export function Reading<T>({ find, missing, children }: { readonly find: (live: Live) => T | null; readonly missing: Missing; readonly children: (found: T, live: Live) => ReactNode }) {
  const live = useContext(LiveContext)
  if (live === null) return <Unread missing={{ words: NO_LIVE_DATA, id: null }} />
  const found = find(live)
  return found === null ? <Unread missing={missing} /> : children(found, live)
}

export const tendyIn = (data: Data, id: string): Tendy | null => data.tendies.find((tendy) => tendy.id === id) ?? null

export const whoIn = (data: Data, id: string): AskWho | null => {
  const tendy = tendyIn(data, id)
  return tendy === null ? null : askWhoOf(data, tendy)
}

export const askIn = ({ data, now }: Live, id: string): AskView | null => {
  const ask = data.asks.find((one) => one.id === id)
  const asker = ask === undefined ? null : tendyIn(data, ask.from)
  return ask === undefined || asker === null ? null : askViewOf(data, asker, ask, now)
}

const under = (data: Data, id: TendyId): readonly TendyId[] => [id, ...data.tendies.filter((tendy) => tendy.parent === id).flatMap((tendy) => under(data, tendy.id))]

export const asksUnder = (live: Live, id: TendyId): readonly AskView[] => {
  const inside = new Set<string>(under(live.data, id))
  return live.data.asks.filter((ask) => inside.has(ask.from)).flatMap((ask) => askIn(live, ask.id) ?? [])
}

export const openGarden = (live: Live, tendy: TendyId) => live.act({ kind: "open", subject: { kind: "tendy", tendy } })

export const pathTo = (data: Data, id: TendyId): readonly Tendy[] => {
  const tendy = tendyIn(data, id)
  if (tendy === null) return []
  return tendy.parent === null ? [tendy] : [...pathTo(data, tendy.parent), tendy]
}

export const gardenNameOf = (tendy: Tendy): string => (tendy.parent === null ? HOME_NAME : tendy.name)

export const stepInto = (live: Live, tendy: Tendy) => live.act({ kind: "open", subject: tendy.parent === null ? { kind: "home" } : { kind: "tendy", tendy: tendy.id } })

export const subjectOf = (tendy: Tendy): Subject => (tendy.parent === null ? { kind: "home" } : { kind: "tendy", tendy: tendy.id })

export const boardIn = (live: Live): Board | null => {
  const tendy = tendyIn(live.data, live.here)
  return tendy === null ? null : fillBoard(subjectOf(tendy), tendy.board, live.data, live.now)
}

export const regionIn = (live: Live, region: string): BoardRegion | null => boardIn(live)?.regions.find((shown) => shown.region.id === region) ?? null
