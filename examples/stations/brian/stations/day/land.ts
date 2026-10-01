// land.ts — a Land block (slice 7; rulings 3 and 4, 2026-09-30): a block in Brian's lane that points at one of PRs' pull requests, by repository and number. Day interprets none of it: each member stands under the block in PRs' own words from the pr-items projection, a stack bottom first when the PR is a stack's root, a merged one as `Merged` while PRs keeps it listed; the block's lead is Land, Brian's press, which opens PRs' `land` request (tend.requests) for that stack or that one PR. PRs answers whether it took the land, and the land's standing — Landing, then Landed, Held with PRs' reason or Cancelled, which it reaches by itself — comes back through the projection as the block's state. Day writes a Log line when a land it asked for ends and raises it in the corner — fading — when it ended Landed or Held; a Landed or Held land stays a row of Needs you until cleared. Once it ended, Clear in the block's ⋯ asks PRs to clear it (`clear-land`) and Day forgets its record of it; a land PRs no longer lists is forgotten at once. The assistant only proposes such a block; it never asks for a land. Imports block, lib/decode, lib/land-requests, log, time; types from asked, lib/pr-items, lib/request-pass, memory and presentation. No Tend import; nothing here reaches node.

import type { LifeState } from "tend/kit"

import type { Asked, Opening } from "./asked"
import { blockStateOf, titleOf, type Block } from "./block"
import { boundedLine, isRecord, isString, isTimestamp } from "./lib/decode"
import { CLEAR_LAND, decodeClearedLand, decodeLanded, LAND, type Land, type PrRef } from "./lib/land-requests"
import type { PrFeed, PrItem, PrLand, PrLandState } from "./lib/pr-items"
import type { Outcome } from "./lib/request-pass"
import { lineOf, refersTo, type LogLine } from "./log"
import type { State } from "./memory"
import type { DrawnBlock, DrawnChild, DrawnCorner, DrawnMenuItem, DrawnPress } from "./presentation"
import { writtenOf, type Instant } from "./time"

/** `clearing` once Brian pressed Clear on an ended land and PRs has not answered. */
export type LandState = "asked" | "accepted" | "refused" | "clearing"
export type EndedState = Exclude<PrLandState, "Landing">
/** How a land Day asked for ended, as PRs published it, and when Day heard it. */
export type LandEnd = { state: EndedState; reason: string; at: Instant }
/** One land Day asked for a block: the request, where it stands, PRs' refusal in its words, the PRs it said it lands, bottom first, and — once PRs published it — how it ended. */
export type LandAsk = { block: string; id: string; state: LandState; reason: string; prs: number[]; at: Instant; end: LandEnd | null }

const STORE = "day.json"
const ID_AT_MOST = 200
const LAND_STATES: readonly LandState[] = ["asked", "accepted", "refused", "clearing"]
const ENDED_STATES: readonly EndedState[] = ["Landed", "Held", "Cancelled"]

export const LAND_PRESS: DrawnPress = { action: "land", label: "Land", icon: "merge" }
export const CLEAR_ITEM: DrawnMenuItem = { label: "Clear", action: "clearLand" }
const NO_FEED = "PRs has published no pull requests yet; Land waits on its list."
const NOT_LISTED = "PRs lists none of these pull requests any more."
const ASKED = "Landing is asked; PRs answers on its next pass."
const ACCEPTED = "PRs is landing it; its words stand on each pull request."
const ENDED = "The land ended; Clear it from the block's ⋯ before landing again."
const CLEARING = "Clearing is asked; PRs answers on its next pass."

export const landRequestOf = (blockId: string): string => `land-${blockId}`
export const clearRequestOf = (blockId: string): string => `clear-land-${blockId}`

const refuse = (reason: string): never => { throw new Error(reason) }

const isRef = (ref: PrRef) => (item: PrItem): boolean => item.number === ref.number && item.repository === ref.repository

/** The land PRs holds on a block's pull request, by its root; none while PRs publishes nothing or lists none there. */
export const standingLandOf = (ref: PrRef, feed: PrFeed): PrLand | undefined =>
  feed.status === "missing" || feed.repository !== ref.repository ? undefined : feed.lands.find((land) => land.root === ref.number)

/** A pull request still open or merged: one closed without merging is never a stack's or a land's (2026-10-01). */
export const isNotClosed = (item: PrItem): boolean => item.isClosed !== true

const stackOf = (ref: PrRef, feed: PrFeed): PrItem[] => {
  const open = feed.items.filter(isNotClosed)
  const root = open.find(isRef(ref))
  if (root === undefined) return []
  const stack = open.filter((item) => item.repository === ref.repository && item.stack.root === root.number)
  if (root.stack.position !== 0 || stack.length < 2) return [root]
  return [...stack].sort((left, right) => left.stack.position - right.stack.position)
}

const isListed = (item: PrItem | undefined): item is PrItem => item !== undefined

/** The pull requests a block's ref stands for, as PRs published them: a land's own, bottom first, merged ones included, while PRs holds one there; else a stack's root with PRs above it, the whole stack bottom first; any other PR alone; none once PRs lists it no more. */
export const membersOf = (ref: PrRef, feed: PrFeed): PrItem[] => {
  const land = standingLandOf(ref, feed)
  if (land === undefined) return stackOf(ref, feed)
  return land.prs.map((number) => feed.items.find(isRef({ repository: ref.repository, number }))).filter(isListed)
}

/** What the land asks: the stack from its root when the ref is a root with PRs above it, else that one PR. */
export const landInputOf = (ref: PrRef, feed: PrFeed): Land =>
  stackOf(ref, feed).length > 1 ? { stackRoot: { repository: ref.repository, number: ref.number } } : { pr: { repository: ref.repository, number: ref.number } }

export const landOf = (state: State, blockId: string): LandAsk | undefined => state.lands.find((ask) => ask.block === blockId)

const pullOf = (state: State, blockId: string): { block: Block; pr: PrRef } => {
  const block = state.blocks.find((each) => each.id === blockId) ?? refuse(`There is no block ${blockId} in the day.`)
  if (block.pr === undefined) return refuse(`${titleOf(block.name)} names no pull request: only a Land block lands.`)
  return { block, pr: block.pr }
}

/** How a block's land stands: PRs' own words while it lists the land, else how Day heard it end, else none. */
type Standing = { state: PrLandState; reason: string }

const standingOf = (ref: PrRef, feed: PrFeed, ask: LandAsk | undefined): Standing | null => {
  const land = standingLandOf(ref, feed)
  if (land !== undefined) return { state: land.state, reason: land.reason }
  const end = ask?.end ?? null
  return end === null ? null : { state: end.state, reason: end.reason }
}

const hasEnded = (standing: Standing | null): standing is Standing => standing !== null && standing.state !== "Landing"

/** Brian's press on Land: the request to open with PRs and the day with it asked. Refused while a land stands asked or taken, once one ended until it is cleared, and while PRs lists none of it. Open `request`, then save `state`. */
export const askLand = (state: State, blockId: string, feed: PrFeed, at: Instant): { state: State; request: Opening } => {
  const { block, pr } = pullOf(state, blockId)
  if (feed.status === "missing") return refuse(NO_FEED)
  const ask = landOf(state, blockId)
  if (ask?.state === "asked") return refuse(ASKED)
  if (ask?.state === "clearing") return refuse(CLEARING)
  const standing = standingOf(pr, feed, ask)
  if (hasEnded(standing)) return refuse(ENDED)
  if (standing !== null || ask?.state === "accepted") return refuse(ACCEPTED)
  const members = stackOf(pr, feed)
  if (members.length === 0) return refuse(`#${pr.number} is not among PRs' pull requests.`)
  const asked: LandAsk = { block: blockId, id: landRequestOf(blockId), state: "asked", reason: "", prs: [], at, end: null }
  const what = members.length > 1 ? `the stack from #${pr.number} · ${members.length} pull requests` : `#${pr.number}`
  return {
    state: { ...state, lands: [...state.lands.filter((each) => each.block !== blockId), asked], log: [...state.log, lineOf(at, `asked PRs to land ${what} · ${titleOf(block.name)}`, refersTo(blockId))] },
    request: { id: asked.id, kind: LAND, input: landInputOf(pr, feed) },
  }
}

const heardOf = (ask: LandAsk, outcome: Exclude<Outcome<unknown>, { state: "pending" }>, at: Instant): { ask: LandAsk; line: LogLine } => {
  if (outcome.state === "refused") return { ask: { ...ask, state: "refused", reason: outcome.refusal }, line: lineOf(at, `PRs did not land it · ${outcome.refusal}`, refersTo(ask.block)) }
  const landed = decodeLanded(outcome.result)
  if (landed === null) return { ask: { ...ask, state: "refused", reason: "PRs answered with no land." }, line: lineOf(at, "PRs did not land it · it answered with no land", refersTo(ask.block)) }
  return { ask: { ...ask, state: "accepted", prs: [...landed.prs] }, line: lineOf(at, `PRs lands ${landed.prs.map((number) => `#${number}`).join(", ")}`, refersTo(ask.block)) }
}

const clearHeardOf = (ask: LandAsk, outcome: Exclude<Outcome<unknown>, { state: "pending" }>, at: Instant): { ask: LandAsk | null; line: LogLine } => {
  if (outcome.state === "settled" && decodeClearedLand(outcome.result) !== null) return { ask: null, line: lineOf(at, "Land cleared", refersTo(ask.block)) }
  const why = outcome.state === "refused" ? outcome.refusal : "it answered with no clear"
  return { ask: { ...ask, state: "accepted" }, line: lineOf(at, `PRs did not clear the land · ${why}`, refersTo(ask.block)) }
}

/** One tick's reading of PRs' answers: each land it answered taken, with the PRs it lands, or refused in its words; each clear it answered done — Day's record of that land forgotten — or refused, the land left ended. Save the state, then forget `heard`. */
export const heardLands = (state: State, asked: Asked, at: Instant): { state: State; heard: string[] } => {
  const outcomeOf = (id: string) => asked.get(id) ?? { state: "pending" as const }
  const lands = state.lands.filter((ask) => ask.state === "asked").flatMap((ask) => {
    const outcome = outcomeOf(ask.id)
    return outcome.state === "pending" ? [] : [{ id: ask.id, block: ask.block, ...heardOf(ask, outcome, at) }]
  })
  const clears = state.lands.filter((ask) => ask.state === "clearing").flatMap((ask) => {
    const outcome = outcomeOf(clearRequestOf(ask.block))
    return outcome.state === "pending" ? [] : [{ id: clearRequestOf(ask.block), block: ask.block, ...clearHeardOf(ask, outcome, at) }]
  })
  const answers = [...lands, ...clears]
  if (answers.length === 0) return { state, heard: [] }
  const byBlock = new Map(answers.map((answer) => [answer.block, answer.ask]))
  return {
    state: {
      ...state,
      lands: state.lands.flatMap((ask) => {
        const next = byBlock.has(ask.block) ? byBlock.get(ask.block)! : ask
        return next === null ? [] : [next]
      }),
      log: [...state.log, ...answers.map((answer) => answer.line)],
    },
    heard: answers.map((answer) => answer.id),
  }
}

const END_WORDS: Record<EndedState, (reason: string) => string> = {
  Landed: () => "Landed",
  Held: (reason) => `Land held · ${reason}`,
  Cancelled: () => "Land cancelled",
}

const isNoticed = (ask: LandAsk): boolean => ask.state === "accepted" && ask.end === null

/** Ruling 3: each land Day asked for that PRs now publishes as ended — Landed, Held or Cancelled — kept with how it ended and when Day heard it, and a Log line for it. What Day heard, in its asks. */
export const endedLands = (state: State, feed: PrFeed, at: Instant): { state: State; ended: LandAsk[] } => {
  const ended = state.lands.filter(isNoticed).flatMap((ask) => {
    const block = state.blocks.find((each) => each.id === ask.block)
    const land = block?.pr === undefined ? undefined : standingLandOf(block.pr, feed)
    if (block === undefined || land === undefined || land.state === "Landing") return []
    return [{ ask: { ...ask, end: { state: land.state, reason: land.reason, at } }, title: titleOf(block.name) }]
  })
  if (ended.length === 0) return { state, ended: [] }
  const byId = new Map(ended.map((each) => [each.ask.id, each.ask]))
  const lines = ended.map((each) => lineOf(at, `${END_WORDS[each.ask.end!.state](each.ask.end!.reason)} · ${each.title}`, refersTo(each.ask.block)))
  return { state: { ...state, lands: state.lands.map((ask) => byId.get(ask.id) ?? ask), log: [...state.log, ...lines] }, ended: ended.map((each) => each.ask) }
}

/** Brian's Clear on an ended land: while PRs still lists it, the `clear-land` request to open and the land marked clearing; once PRs lists it no more, Day forgets it at once. Refused while the land stands, or when none ended there. Open `request` when there is one, then save `state`. */
export const askClearLand = (state: State, blockId: string, feed: PrFeed, at: Instant): { state: State; request: Opening | null } => {
  const { block, pr } = pullOf(state, blockId)
  const ask = landOf(state, blockId)
  if (ask?.state === "clearing") return refuse(CLEARING)
  const standing = standingOf(pr, feed, ask)
  if (!hasEnded(standing)) return refuse(`${titleOf(block.name)} has no ended land to clear.`)
  const others = state.lands.filter((each) => each.block !== blockId)
  if (feed.status !== "missing" && standingLandOf(pr, feed) === undefined) {
    return { state: { ...state, lands: others, log: [...state.log, lineOf(at, "Land cleared", refersTo(blockId))] }, request: null }
  }
  const clearing: LandAsk = ask === undefined
    ? { block: blockId, id: landRequestOf(blockId), state: "clearing", reason: "", prs: [], at, end: { state: standing.state as EndedState, reason: standing.reason, at } }
    : { ...ask, state: "clearing" }
  return {
    state: { ...state, lands: [...others, clearing], log: [...state.log, lineOf(at, `asked PRs to clear the land · ${titleOf(block.name)}`, refersTo(blockId))] },
    request: { id: clearRequestOf(blockId), kind: CLEAR_LAND, input: { root: { repository: pr.repository, number: pr.number } } },
  }
}

const SHOW_IN_LOG: DrawnPress = { action: "showRecord", label: "Show in Log", icon: "chevron_r" }
const NOTICED: readonly EndedState[] = ["Landed", "Held"]

const isNotice = (state: State) => (ask: LandAsk): ask is LandAsk & { end: LandEnd } =>
  ask.state === "accepted" && ask.end !== null && NOTICED.includes(ask.end.state) && ask.end.at >= state.undo.last.at

/** Ruling 3's notification, one corner line: the last land Day asked for that ended Landed or Held — it fades after 15 s (needs-you rulings), its row staying in Needs you until Clear; a Cancelled land is a Log line only. Else the corner as it was. */
export const landCornerOf = (state: State, otherwise: DrawnCorner): DrawnCorner => {
  const ask = state.lands.filter(isNotice(state)).sort((left, right) => right.end.at - left.end.at)[0]
  const block = ask === undefined ? undefined : state.blocks.find((each) => each.id === ask.block)
  if (ask === undefined || block === undefined) return otherwise
  return { key: `land:${ask.id}:${ask.end.at}`, words: `${END_WORDS[ask.end.state](ask.end.reason)} · ${titleOf(block.name)}`, reason: "", press: SHOW_IN_LOG, fades: true }
}

const landPressOf = (feed: PrFeed, members: readonly PrItem[], ask: LandAsk | undefined, standing: Standing | null): DrawnPress => {
  if (feed.status === "missing") return { ...LAND_PRESS, reason: NO_FEED }
  if (ask?.state === "asked") return { ...LAND_PRESS, reason: ASKED }
  if (ask?.state === "clearing") return { ...LAND_PRESS, reason: CLEARING }
  if (hasEnded(standing)) return { ...LAND_PRESS, reason: ENDED }
  if (standing !== null || ask?.state === "accepted") return { ...LAND_PRESS, reason: ACCEPTED }
  if (members.length === 0) return { ...LAND_PRESS, reason: NOT_LISTED }
  return LAND_PRESS
}

const FEED_FACTS: Record<PrFeed["status"], string[]> = { missing: ["PRs has published nothing"], stale: ["PRs' list is stale"], fresh: [] }

const askFactsOf = (ask: LandAsk | undefined): string[] => {
  if (ask?.state === "refused") return [`PRs refused: ${ask.reason}`]
  if (ask?.state === "asked") return ["Landing asked"]
  if (ask?.state === "accepted") return ["Landing"]
  return []
}

/** A land's state as the block wears it: its word first, PRs' reason after it; a Held one needs Brian. */
const LAND_LIFE: Record<PrLandState, LifeState> = { Landing: "working", Landed: "settled", Held: "needs", Cancelled: "resting" }

/** A member as the block draws it: `#n · title · PRs' words` — its landing words while a land stands on it, else its row's, `Merged` once it merged — and Open in PRs in its ⋯. */
const memberOf = (item: PrItem): DrawnChild => ({
  id: `#${item.number}`,
  title: item.title,
  state: item.isMerged ? "settled" : item.landing === null ? "resting" : "working",
  word: item.isMerged ? "Merged" : item.landing ?? item.reason,
  age: "",
  menu: [{ label: "Open in PRs", action: "openPr", href: item.url }],
})

/** Neither delegating a Land block to a worker nor attaching it a repository means anything: PRs lands it. */
const LAND_BLOCK_DROPS: readonly string[] = ["delegate", "attach"]
const isKept = (item: DrawnMenuItem): boolean => !LAND_BLOCK_DROPS.includes(item.action)

const clearItemsOf = (ask: LandAsk | undefined, standing: Standing | null): DrawnMenuItem[] => {
  if (!hasEnded(standing)) return []
  return [ask?.state === "clearing" ? { ...CLEAR_ITEM, reason: CLEARING } : CLEAR_ITEM]
}

const standingWordsOf = (standing: Standing): string => [standing.state, ...(standing.reason === "" ? [] : [standing.reason])].join(" · ")

/** A block as drawn, and — when it points at a pull request — its members under it, Land leading; the land's state as the block's own once there is one — Landing, Landed, Held with PRs' reason, Cancelled —, else the land's standing after its state word; Clear in its ⋯ once the land ended. */
export const landDrawnOf = (state: State, feed: PrFeed, now: Instant) => (drawn: DrawnBlock): DrawnBlock => {
  const block = state.blocks.find((each) => each.id === drawn.id)
  if (block?.pr === undefined) return drawn
  const members = membersOf(block.pr, feed)
  const ask = landOf(state, block.id)
  const standing = standingOf(block.pr, feed, ask)
  const drawnWith = { ...drawn, press: landPressOf(feed, members, ask, standing), menu: [...drawn.menu.filter(isKept), ...clearItemsOf(ask, standing)], children: members.map(memberOf) }
  if (standing !== null) {
    return { ...drawnWith, state: LAND_LIFE[standing.state], headline: [standingWordsOf(standing), ...FEED_FACTS[feed.status]].join(" · "), headlineTone: standing.state === "Held" ? "warn" : "none", ...(standing.state === "Held" ? { needsYou: true } : {}) }
  }
  const facts = [...FEED_FACTS[feed.status], ...askFactsOf(ask), ...(feed.status !== "missing" && members.length === 0 ? [NOT_LISTED] : [])]
  return { ...drawnWith, headline: [blockStateOf(block, now).word, ...facts].join(" · "), headlineTone: facts.length === 0 || ask?.state === "accepted" ? "none" : "warn" }
}

/** PRs' pull requests and lands as the assistant reads them, one a line, in PRs' words. */
export const prLinesOf = (feed: PrFeed): string[] => {
  if (feed.status === "missing") return ["PRs has published nothing yet."]
  const lines = feed.items.slice(0, 80).map((item) => [`#${item.number}`, item.title, item.reason, `stack root #${item.stack.root} position ${item.stack.position}`, ...(item.landing === null ? [] : [item.landing])].join(" · "))
  const lands = feed.lands.map((land) => [`land from #${land.root}`, land.prs.map((number) => `#${number}`).join(", "), standingWordsOf(land)].join(" · "))
  return feed.status === "stale" ? ["PRs' list is stale; these may have changed.", ...lines, ...lands] : [...lines, ...lands]
}

const encodeEnd = (end: LandEnd | null) => (end === null ? null : { ...end, at: writtenOf(end.at) })

export const encodeLand = (ask: LandAsk) => ({ ...ask, prs: [...ask.prs], at: writtenOf(ask.at), end: encodeEnd(ask.end) })

const isEnd = (value: unknown): boolean => isRecord(value) && ENDED_STATES.includes(value.state as EndedState) && isString(value.reason) && isTimestamp(value.at)

const endOf = (value: unknown): LandEnd | null => {
  if (!isRecord(value)) return null
  return { state: value.state as EndedState, reason: value.reason as string, at: Date.parse(value.at as string) }
}

/** A land written before lands ended by themselves has no end. */
export const decodeLand = (value: unknown): LandAsk => {
  if (!isRecord(value) || !boundedLine(value.block, ID_AT_MOST) || !boundedLine(value.id, ID_AT_MOST) || !LAND_STATES.includes(value.state as LandState) || !isString(value.reason) ||
      !Array.isArray(value.prs) || !value.prs.every((pr) => Number.isSafeInteger(pr) && pr > 0) || !isTimestamp(value.at) || !(value.end === undefined || value.end === null || isEnd(value.end))) {
    throw new Error(`A land Day asked of PRs in ${STORE} is not one: its block, request, state, refusal, pull requests, instant and how it ended.`)
  }
  return { block: value.block, id: value.id, state: value.state as LandState, reason: value.reason, prs: [...(value.prs as number[])], at: Date.parse(value.at), end: endOf(value.end) }
}

export const encodePr = (pr: PrRef): PrRef => ({ repository: pr.repository, number: pr.number })

export const isPrRef = (value: unknown): value is PrRef => isRecord(value) && boundedLine(value.repository, ID_AT_MOST) && Number.isSafeInteger(value.number) && (value.number as number) > 0
