// land.ts — a Land block (slice 7, 2026-09-30): a block in Brian's lane that points at one of PRs' pull requests, by repository and number. Day interprets none of it: each member stands under the block in PRs' own words from the pr-items projection, a stack bottom first when the PR is a stack's root; the block's lead is Land, Brian's press, which opens PRs' `land` request (tend.requests) for that stack or that one PR. PRs answers whether it took the land, and its landing words come back through the projection. The assistant only proposes such a block; it never asks for a land. Imports block, lib/decode, lib/land-requests, log, time; types from asked, lib/pr-items, lib/request-pass, memory and presentation. No Tend import; nothing here reaches node.

import type { Asked, Opening } from "./asked"
import { blockStateOf, titleOf, type Block } from "./block"
import { boundedLine, isRecord, isString, isTimestamp } from "./lib/decode"
import { decodeLanded, LAND, type Land, type PrRef } from "./lib/land-requests"
import type { PrFeed, PrItem } from "./lib/pr-items"
import type { Outcome } from "./lib/request-pass"
import { lineOf, refersTo, type LogLine } from "./log"
import type { State } from "./memory"
import type { DrawnBlock, DrawnChild, DrawnMenuItem, DrawnPress } from "./presentation"
import { writtenOf, type Instant } from "./time"

export type LandState = "asked" | "accepted" | "refused"
/** One land Day asked for a block: the request, where it stands, PRs' refusal in its words, and the PRs it said it lands, bottom first. */
export type LandAsk = { block: string; id: string; state: LandState; reason: string; prs: number[]; at: Instant }

const STORE = "day.json"
const ID_AT_MOST = 200
const LAND_STATES: readonly LandState[] = ["asked", "accepted", "refused"]

export const LAND_PRESS: DrawnPress = { action: "land", label: "Land", icon: "merge" }
const NO_FEED = "PRs has published no pull requests yet; Land waits on its list."
const NOT_LISTED = "PRs lists none of these pull requests any more."
const ASKED = "Landing is asked; PRs answers on its next pass."
const ACCEPTED = "PRs is landing it; its words stand on each pull request."

export const landRequestOf = (blockId: string): string => `land-${blockId}`

const refuse = (reason: string): never => { throw new Error(reason) }

const isRef = (ref: PrRef) => (item: PrItem): boolean => item.number === ref.number && item.repository === ref.repository

/** The pull requests a block's ref stands for, as PRs published them: a stack's root with PRs above it, the whole stack bottom first; any other PR alone; none once PRs lists it no more. */
export const membersOf = (ref: PrRef, feed: PrFeed): PrItem[] => {
  const root = feed.items.find(isRef(ref))
  if (root === undefined) return []
  const stack = feed.items.filter((item) => item.repository === ref.repository && item.stack.root === root.number)
  if (root.stack.position !== 0 || stack.length < 2) return [root]
  return [...stack].sort((left, right) => left.stack.position - right.stack.position)
}

/** What the land asks: the stack from its root when the ref is a root with PRs above it, else that one PR. */
export const landInputOf = (ref: PrRef, feed: PrFeed): Land =>
  membersOf(ref, feed).length > 1 ? { stackRoot: { repository: ref.repository, number: ref.number } } : { pr: { repository: ref.repository, number: ref.number } }

export const landOf = (state: State, blockId: string): LandAsk | undefined => state.lands.find((ask) => ask.block === blockId)

const pullOf = (state: State, blockId: string): { block: Block; pr: PrRef } => {
  const block = state.blocks.find((each) => each.id === blockId) ?? refuse(`There is no block ${blockId} in the day.`)
  if (block.pr === undefined) return refuse(`${titleOf(block.name)} names no pull request: only a Land block lands.`)
  return { block, pr: block.pr }
}

/** Brian's press on Land: the request to open with PRs and the day with it asked. Refused while a land stands asked or taken, and while PRs lists none of it. Open `request`, then save `state`. */
export const askLand = (state: State, blockId: string, feed: PrFeed, at: Instant): { state: State; request: Opening } => {
  const { block, pr } = pullOf(state, blockId)
  if (feed.status === "missing") return refuse(NO_FEED)
  const standing = landOf(state, blockId)
  if (standing?.state === "asked") return refuse(ASKED)
  if (standing?.state === "accepted") return refuse(ACCEPTED)
  const members = membersOf(pr, feed)
  if (members.length === 0) return refuse(`#${pr.number} is not among PRs' pull requests.`)
  const ask: LandAsk = { block: blockId, id: landRequestOf(blockId), state: "asked", reason: "", prs: [], at }
  const what = members.length > 1 ? `the stack from #${pr.number} · ${members.length} pull requests` : `#${pr.number}`
  return {
    state: { ...state, lands: [...state.lands.filter((each) => each.block !== blockId), ask], log: [...state.log, lineOf(at, `asked PRs to land ${what} · ${titleOf(block.name)}`, refersTo(blockId))] },
    request: { id: ask.id, kind: LAND, input: landInputOf(pr, feed) },
  }
}

const heardOf = (ask: LandAsk, outcome: Exclude<Outcome<unknown>, { state: "pending" }>, at: Instant): { ask: LandAsk; line: LogLine } => {
  if (outcome.state === "refused") return { ask: { ...ask, state: "refused", reason: outcome.refusal }, line: lineOf(at, `PRs did not land it · ${outcome.refusal}`, refersTo(ask.block)) }
  const landed = decodeLanded(outcome.result)
  if (landed === null) return { ask: { ...ask, state: "refused", reason: "PRs answered with no land." }, line: lineOf(at, "PRs did not land it · it answered with no land", refersTo(ask.block)) }
  return { ask: { ...ask, state: "accepted", prs: [...landed.prs] }, line: lineOf(at, `PRs lands ${landed.prs.map((number) => `#${number}`).join(", ")}`, refersTo(ask.block)) }
}

/** One tick's reading of PRs' answers: each land it answered taken, with the PRs it lands, or refused in its words. Save the state, then forget `heard`. */
export const heardLands = (state: State, asked: Asked, at: Instant): { state: State; heard: string[] } => {
  const answers = state.lands.filter((ask) => ask.state === "asked").flatMap((ask) => {
    const outcome = asked.get(ask.id) ?? { state: "pending" as const }
    return outcome.state === "pending" ? [] : [heardOf(ask, outcome, at)]
  })
  if (answers.length === 0) return { state, heard: [] }
  const byId = new Map(answers.map((answer) => [answer.ask.id, answer.ask]))
  return {
    state: { ...state, lands: state.lands.map((ask) => byId.get(ask.id) ?? ask), log: [...state.log, ...answers.map((answer) => answer.line)] },
    heard: answers.map((answer) => answer.ask.id),
  }
}

const landPressOf = (feed: PrFeed, members: readonly PrItem[], ask: LandAsk | undefined): DrawnPress => {
  if (feed.status === "missing") return { ...LAND_PRESS, reason: NO_FEED }
  if (ask?.state === "asked") return { ...LAND_PRESS, reason: ASKED }
  if (ask?.state === "accepted") return { ...LAND_PRESS, reason: ACCEPTED }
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

/** A member as the block draws it: `#n · title · PRs' words` — its landing words while a land stands on it, else its row's — and Open in PRs in its ⋯. */
const memberOf = (item: PrItem): DrawnChild => ({
  id: `#${item.number}`,
  title: item.title,
  state: item.landing === null ? "resting" : "working",
  word: item.landing ?? item.reason,
  age: "",
  menu: [{ label: "Open in PRs", action: "openPr", href: item.url }],
})

/** Neither delegating a Land block to a worker nor attaching it a repository means anything: PRs lands it. */
const LAND_BLOCK_DROPS: readonly string[] = ["delegate", "attach"]
const isKept = (item: DrawnMenuItem): boolean => !LAND_BLOCK_DROPS.includes(item.action)

/** A block as drawn, and — when it points at a pull request — its members under it, Land leading, and the land's standing after its state word. */
export const landDrawnOf = (state: State, feed: PrFeed, now: Instant) => (drawn: DrawnBlock): DrawnBlock => {
  const block = state.blocks.find((each) => each.id === drawn.id)
  if (block?.pr === undefined) return drawn
  const members = membersOf(block.pr, feed)
  const ask = landOf(state, block.id)
  const facts = [...FEED_FACTS[feed.status], ...askFactsOf(ask), ...(feed.status !== "missing" && members.length === 0 ? [NOT_LISTED] : [])]
  return {
    ...drawn,
    headline: [blockStateOf(block, now).word, ...facts].join(" · "),
    headlineTone: facts.length === 0 || ask?.state === "accepted" ? "none" : "warn",
    press: landPressOf(feed, members, ask),
    menu: drawn.menu.filter(isKept),
    children: members.map(memberOf),
  }
}

/** PRs' pull requests as the assistant reads them, one a line, in PRs' words. */
export const prLinesOf = (feed: PrFeed): string[] => {
  if (feed.status === "missing") return ["PRs has published nothing yet."]
  const lines = feed.items.slice(0, 80).map((item) => [`#${item.number}`, item.title, item.reason, `stack root #${item.stack.root} position ${item.stack.position}`, ...(item.landing === null ? [] : [item.landing])].join(" · "))
  return feed.status === "stale" ? ["PRs' list is stale; these may have changed.", ...lines] : lines
}

export const encodeLand = (ask: LandAsk) => ({ ...ask, prs: [...ask.prs], at: writtenOf(ask.at) })

export const decodeLand = (value: unknown): LandAsk => {
  if (!isRecord(value) || !boundedLine(value.block, ID_AT_MOST) || !boundedLine(value.id, ID_AT_MOST) || !LAND_STATES.includes(value.state as LandState) || !isString(value.reason) ||
      !Array.isArray(value.prs) || !value.prs.every((pr) => Number.isSafeInteger(pr) && pr > 0) || !isTimestamp(value.at)) {
    throw new Error(`A land Day asked of PRs in ${STORE} is not one: its block, request, state, refusal, pull requests and instant.`)
  }
  return { block: value.block, id: value.id, state: value.state as LandState, reason: value.reason, prs: [...(value.prs as number[])], at: Date.parse(value.at) }
}

export const encodePr = (pr: PrRef): PrRef => ({ repository: pr.repository, number: pr.number })

export const isPrRef = (value: unknown): value is PrRef => isRecord(value) && boundedLine(value.repository, ID_AT_MOST) && Number.isSafeInteger(value.number) && (value.number as number) > 0
