import { createContext, useContext, useMemo, type ReactNode } from "react"

import { TendyId, type Subject } from "../../../../packages/protocol/src/index"
import { askerWords, askViewOf, askWhoOf } from "../../../../packages/view/src/asks"
import { fillBoard, gardenFactsOf, gardenLineOf, holdsWaits, listWaits, type GardenLine } from "../../../../packages/view/src/fill"
import { homeOf, isListed, type Act, type AskView, type AskWho, type Board, type BoardRegion, type Data, type DetailsView, type HoldsView, type Tendy } from "../../../../packages/view/src/index"
import { boardOffered, type Offered } from "../../../../packages/view/src/offered"
import { nameIn, tendyOfCall, waitingWords, waitsWords } from "../../../../packages/view/src/waiting"
import type { Send } from "./acts"
import { useWords, WordsContext } from "../transcript/markdown"
import { tendyRefsOf } from "../transcript/tendy-refs"

export type InView = { readonly kind: "garden" } | { readonly kind: "terminal"; readonly tendy: TendyId } | { readonly kind: "page"; readonly page: Subject["kind"] }

export const GARDEN_IN_VIEW: InView = { kind: "garden" }

export const inViewOf = (shown: Subject, garden: boolean): InView => {
  if (garden) return GARDEN_IN_VIEW
  if (shown.kind === "terminal") return { kind: "terminal", tendy: shown.tendy }
  return { kind: "page", page: shown.kind }
}

export const footOf = ({ inView, here }: Moment): TendyId | null => {
  if (inView.kind === "garden") return here
  if (inView.kind === "terminal") return inView.tendy
  return null
}

export type Moment = { readonly data: Data; readonly now: number; readonly here: TendyId; readonly inView: InView }

export type Live = Moment & { readonly act: Send }

export const gardenInView = (live: Live): TendyId | null => (live.inView.kind === "garden" ? live.here : null)

const LiveContext = createContext<Live | null>(null)

export function LiveData({ live, children }: { readonly live: Live; readonly children: ReactNode }) {
  return <LiveContext.Provider value={live}>{children}</LiveContext.Provider>
}

export const NO_LIVE_DATA = "Nothing live reaches this part here."

export type Missing = { readonly words: string }

export function Unread({ missing }: { readonly missing: Missing }) {
  return (
    <p data-unread="" className="m-0 text-meta text-muted">
      {missing.words}
    </p>
  )
}

export const useLive = (): Live => {
  const live = useContext(LiveContext)
  if (live === null) throw new Error(NO_LIVE_DATA)
  return live
}

export function Reading<T>({ find, missing, children }: { readonly find: (live: Live) => T | null; readonly missing: Missing; readonly children: (found: T, live: Live) => ReactNode }) {
  const live = useLive()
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

export const helpersOf = (data: Data, tendy: TendyId): readonly TendyId[] => data.tendies.filter((one) => one.parent === tendy && !isListed(one)).map((one) => one.id)

export const ownAskIn = (live: Live, id: string): AskView | null => {
  const ask = live.data.asks.find((one) => one.id === id)
  const own = ask !== undefined && (ask.from === live.here || helpersOf(live.data, live.here).includes(ask.from))
  return own ? askIn(live, id) : null
}

const under = (data: Data, id: TendyId): readonly TendyId[] => [id, ...data.tendies.filter((tendy) => tendy.parent === id).flatMap((tendy) => under(data, tendy.id))]

export const asksUnder = (live: Live, id: TendyId): readonly AskView[] => {
  const inside = new Set<string>(under(live.data, id))
  return live.data.asks.filter((ask) => inside.has(ask.from)).flatMap((ask) => askIn(live, ask.id) ?? [])
}

export type Needed = { readonly key: string; readonly asker: string; readonly line: string; readonly alone: string; readonly on: "you" | "link"; readonly open: Act }

export const neededOfAsk = (ask: AskView): Needed => ({ key: ask.key, asker: ask.who.id, line: `${askerWords(ask.who.name)}: ${ask.line}`, alone: ask.line, on: "you", open: ask.open })

export const needsUnder = (live: Live, id: TendyId): readonly Needed[] => {
  const { data } = live
  const inside = under(data, id)
  const held = new Set<string>(inside)
  const stepIn = (tendy: TendyId): Act => ({ kind: "open", subject: { kind: "tendy", tendy } })
  const named = inside.flatMap((tendy): readonly Needed[] => {
    const proposed = tendyIn(data, tendy)?.proposedName ?? null
    return proposed === null ? [] : [{ key: `name-${tendy}`, asker: tendy, line: `${nameIn(data, tendy)} proposes the name “${proposed}”`, alone: `Proposes the name “${proposed}”`, on: "you", open: stepIn(tendy) }]
  })
  const deleting = data.deletions.flatMap((line): readonly Needed[] => {
    if (line.deletion === null || !held.has(line.deletion.by)) return []
    const words = `proposes deleting ${line.name} for good`
    return [{ key: `deletion-${line.id}`, asker: line.deletion.by, line: `${nameIn(data, line.deletion.by)} ${words}`, alone: `${words.charAt(0).toUpperCase()}${words.slice(1)}`, on: "you", open: stepIn(line.deletion.by) }]
  })
  const calls = data.waiting.flatMap((call): readonly Needed[] => {
    const tendy = tendyOfCall(data, call)
    if (tendy === null || !held.has(tendy)) return []
    const what = waitingWords(data, call)
    const words = call.refused === null ? waitsWords(what, call.machine) : `${what} was refused on ${call.machine}: ${call.refused.why}`
    return [{ key: call.id, asker: tendy, line: words, alone: words, on: call.refused === null ? "link" : "you", open: stepIn(tendy) }]
  })
  const waits = calls.filter((need) => need.on === "you")
  const asks = asksUnder(live, id)
  const ownFirst = [...asks.filter((ask) => ask.raisedBy === "itself"), ...asks.filter((ask) => ask.raisedBy === "tend")]
  return [...ownFirst.map(neededOfAsk), ...named, ...deleting, ...waits, ...calls.filter((need) => need.on === "link")]
}

export const waitsOnYou = (live: Live, id: TendyId): boolean => needsUnder(live, id).some((need) => need.on === "you")

export const waitersIn = (live: Live): readonly TendyId[] => {
  const home = homeOf(live.data)
  if (home === null) return []
  return [...new Set(needsUnder(live, home.id).flatMap((need) => (need.on === "you" ? [TendyId.spelled(need.asker)] : [])))]
}

export const openGarden = (live: Live, tendy: TendyId) => live.act({ kind: "open", subject: { kind: "tendy", tendy } })

export function GardensInWords({ children }: { readonly children: ReactNode }) {
  const live = useLive()
  const words = useWords()
  const { tendies } = live.data
  const { act } = live
  const named = useMemo(() => ({ ...words, tendies: tendyRefsOf(tendies, (tendy) => void act({ kind: "open", subject: { kind: "tendy", tendy } })) }), [words, tendies, act])
  return <WordsContext.Provider value={named}>{children}</WordsContext.Provider>
}

export const pathTo = (data: Data, id: TendyId): readonly Tendy[] => {
  const tendy = tendyIn(data, id)
  if (tendy === null) return []
  return tendy.parent === null ? [tendy] : [...pathTo(data, tendy.parent), tendy]
}

export const stepInto = (live: Live, line: GardenLine) => live.act({ kind: "open", subject: line.subject })

export const subjectOf = (data: Data, tendy: Tendy): Subject => gardenLineOf(data, tendy).subject

export const standingIn = (live: Moment, id: TendyId): DetailsView | null => {
  const tendy = tendyIn(live.data, id)
  return tendy === null ? null : gardenFactsOf(subjectOf(live.data, tendy), live.data, live.now).details
}

const wholeBoardIn = (live: Live): Board | null => {
  const tendy = tendyIn(live.data, live.here)
  return tendy === null ? null : fillBoard(subjectOf(live.data, tendy), tendy.board, live.data, live.now)
}

export const boardIn = (live: Live, offered: Offered): Board | null => {
  const whole = wholeBoardIn(live)
  return whole === null ? null : boardOffered(whole, offered)
}

export type RegionPlaced = { readonly kind: "shown"; readonly shown: BoardRegion } | { readonly kind: "withheld" }

export const regionPlacedIn = (live: Live, region: string, offered: Offered): RegionPlaced | null => {
  const whole = wholeBoardIn(live)
  if (whole === null || !whole.regions.some((shown) => shown.region.id === region)) return null
  const shown = boardOffered(whole, offered).regions.find((one) => one.region.id === region)
  return shown === undefined ? { kind: "withheld" } : { kind: "shown", shown }
}

export const regionIn = (live: Live, region: string, offered: Offered): BoardRegion | null => {
  const placed = regionPlacedIn(live, region, offered)
  return placed !== null && placed.kind === "shown" ? placed.shown : null
}

export const holdsIn = (live: Live): HoldsView | null => {
  const tendy = tendyIn(live.data, live.here)
  return tendy === null ? null : gardenFactsOf(subjectOf(live.data, tendy), live.data, live.now).holds
}

const regionWaits = (live: Live, region: string, offered: Offered): number => {
  const view = regionIn(live, region, offered)?.view
  return view === undefined || view === null || view.shape !== "list" ? 0 : listWaits(view.view)
}

export const waitsBehind = (live: Live, offered: Offered, holds: boolean, regions: readonly string[]): number => {
  const held = holds ? holdsIn(live) : null
  return (held === null ? 0 : holdsWaits(held)) + regions.reduce((sum, region) => sum + regionWaits(live, region, offered), 0)
}
