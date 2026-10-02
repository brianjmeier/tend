// landing.ts — a land Brian asked for: the PRs it lands, bottom first, kept on disk; where each stands now, read off GitHub's facts and what the land already did; and how the land ends by itself — Landed, or Held with the reason — kept with its merged PRs until Brian clears it. Only a land request opens one: nothing here merges on its own. Imports memory, published, rules, lanes, view, lib/pr-items-shape.

import { isPrSession, type PrLand, type PrSession } from "./lib/pr-items-shape"
import { stackOrder } from "./lanes"
import type { PullRequest } from "./memory"
import { sessionsPublishedOf } from "./published"
import { hasGivenUp, isBusy, isCaughtUp } from "./rules"
import { landRefusalOf, type Row } from "./view"

/** `title`, `url` and its lane `sessions` as the PR stood when last read open: a merged PR stays listed in them. A land recorded before sessions were kept has none. */
export type LandMember = { pr: number; parent: number | null; title: string; url: string; sessions?: PrSession[] }
/** The auto merge a Held land turned off on the PRs it had armed itself that had not merged (answer 10, 2026-10-01): `disarmed` where GitHub took it, `stillArmed` where it refused, and why. A land that ended before this was kept has neither. */
export type Disarm = { disarmed?: number[]; stillArmed?: { pr: number; why: string }[] }
/** How a land ended: every PR merged; one it cannot move past, `pr` and its own `reason`; or Brian withdrew it after a PR of it merged. */
export type LandEnd = { state: "Landed" } | ({ state: "Held"; pr: number; reason: string } & Disarm) | { state: "Cancelled" }
/** `id` is the request that asked it; `armed` when the land turned each PR's auto merge on; `rebasing` the promoted children whose rebase it pressed; `refused` a press GitHub or the lane refused, and why; `end` how and when it ended, null while it stands. */
export type LandIntent = {
  id: string
  root: number
  members: LandMember[]
  armed: { pr: number; at: number }[]
  rebasing: number[]
  refused: { pr: number; why: string }[]
  merged: number[]
  closed: number[]
  at: number
  end: (LandEnd & { at: number }) | null
}

export type MemberState = "Merged" | "Merging" | "Rebasing" | "Waiting" | "Held"
/** What the land does next for the PR: turn its auto merge on, press its rebase, or ask GitHub whether it merged. */
export type Step = "arm" | "rebase" | "check" | null
export type Standing = { pr: number; state: MemberState; reason: string; step: Step }

type Seen = { member: LandMember; pr: PullRequest | undefined; intent: LandIntent; me: string }
type Situation = { holds: (seen: Seen) => boolean; state: MemberState; reason: (seen: Seen) => string; step: Step }

const MAIN = "main"
const openOf = (seen: Seen): PullRequest => seen.pr!
const armedAt = (seen: Seen): number | null => seen.intent.armed.find((armed) => armed.pr === seen.member.pr)?.at ?? null
const refusalOf = (seen: Seen): string | null => seen.intent.refused.find((refused) => refused.pr === seen.member.pr)?.why ?? null
const isParentClosed = (seen: Seen) => seen.member.parent !== null && seen.intent.closed.includes(seen.member.parent)
const isParentOpen = (seen: Seen) => seen.member.parent !== null && !seen.intent.merged.includes(seen.member.parent)
const isPromoting = (seen: Seen) => openOf(seen).gh.promoteFrom !== null
const isRebasePressed = (seen: Seen) => seen.intent.rebasing.includes(seen.member.pr)
const isFixing = (seen: Seen) => isPromoting(seen) || isBusy(openOf(seen).memory)
/* A read that has not caught up with Tend's last act on the PR — turning its auto merge on among them — cannot show it yet. */
const isArmedAfterRead = (seen: Seen) => armedAt(seen) !== null && !isCaughtUp.holds(openOf(seen), seen.me)
const isStillArmedBySelf = (seen: Seen) => armedAt(seen) !== null && !seen.intent.merged.includes(seen.member.pr) && seen.pr !== undefined && (openOf(seen).gh.isAutoMergeOn || isArmedAfterRead(seen))

/** The open PRs whose auto merge this land turned on and that have not merged, while it is still on as far as Tend can tell: the ones a Held land turns off. Auto merge Brian or anyone else turned on is not the land's. */
export const selfArmedOf = (intent: LandIntent, open: (pr: number) => PullRequest | undefined, me: string): number[] =>
  intent.members.filter((member) => isStillArmedBySelf({ member, pr: open(member.pr), intent, me })).map((member) => member.pr)

// Read top-down; the first that holds is the PR's standing. The land moves a PR only past a merged parent and a finished rebase, and never past a gate its row calls bad.
const SITUATIONS: Situation[] = [
  { holds: (seen) => seen.intent.merged.includes(seen.member.pr), state: "Merged", reason: () => "", step: null },
  { holds: (seen) => seen.intent.closed.includes(seen.member.pr), state: "Held", reason: () => "closed without merging", step: null },
  { holds: (seen) => seen.pr === undefined, state: "Waiting", reason: () => "gone from the open list", step: "check" },
  { holds: isParentClosed, state: "Held", reason: (seen) => `#${seen.member.parent} was closed`, step: null },
  { holds: isParentOpen, state: "Waiting", reason: (seen) => `after #${seen.member.parent}`, step: null },
  { holds: (seen) => refusalOf(seen) !== null, state: "Held", reason: (seen) => refusalOf(seen)!, step: null },
  { holds: (seen) => isPromoting(seen) && hasGivenUp(openOf(seen)), state: "Held", reason: () => "the rebase onto main failed", step: null },
  { holds: (seen) => isPromoting(seen) && !isRebasePressed(seen), state: "Rebasing", reason: () => "onto main", step: "rebase" },
  { holds: isFixing, state: "Rebasing", reason: () => "onto main", step: null },
  { holds: (seen) => openOf(seen).gh.isQueued, state: "Merging", reason: () => "in the merge queue", step: null },
  { holds: (seen) => openOf(seen).gh.isAutoMergeOn || isArmedAfterRead(seen), state: "Merging", reason: () => "auto merge on", step: null },
  { holds: (seen) => armedAt(seen) !== null, state: "Held", reason: () => "auto merge was turned off", step: null },
  { holds: (seen) => openOf(seen).gh.isDraft, state: "Waiting", reason: () => "draft", step: null },
  { holds: (seen) => openOf(seen).gh.baseRef !== MAIN, state: "Waiting", reason: (seen) => `based on ${openOf(seen).gh.baseRef}`, step: null },
  { holds: (seen) => landRefusalOf(openOf(seen), seen.me) !== null, state: "Held", reason: (seen) => landRefusalOf(openOf(seen), seen.me)!, step: null },
  { holds: () => true, state: "Merging", reason: () => "auto merge on", step: "arm" },
]

export const standingsOf = (intent: LandIntent, open: (pr: number) => PullRequest | undefined, me: string): Standing[] =>
  intent.members.map((member) => {
    const seen: Seen = { member, pr: open(member.pr), intent, me }
    const situation = SITUATIONS.find((candidate) => candidate.holds(seen))!
    return { pr: member.pr, state: situation.state, reason: situation.reason(seen), step: situation.step }
  })

const prList = (prs: readonly number[]): string => prs.map((pr) => `#${pr}`).join(", ")

/** What a Held land says of the auto merge it turned off, after its reason. */
export const disarmWordsOf = (disarm: Disarm): string[] => [
  ...(disarm.disarmed === undefined || disarm.disarmed.length === 0 ? [] : [`auto merge turned off on ${prList(disarm.disarmed)}`]),
  ...(disarm.stillArmed ?? []).map((still) => `auto merge is still on for #${still.pr}: ${still.why}`),
]

const said = (standing: Standing): string => [standing.state, standing.reason].filter((part) => part !== "").join(" · ")

/** The land's words on each PR it holds while it stands: the lowest yet to merge says the stack's — `Landing · #12 next`, or its own when it is held — the others their own, a merged one `Merged`. */
export const wordsOf = (standings: Standing[]): Map<number, string> => {
  const left = standings.filter((standing) => standing.state !== "Merged")
  const [lead, next] = left
  const words = new Map(standings.map((standing) => [standing.pr, said(standing)]))
  if (lead !== undefined && lead.state !== "Held") words.set(lead.pr, ["Landing", ...(lead.state === "Merging" ? [] : [said(lead)]), ...(next === undefined ? [] : [`#${next.pr} next`])].join(" · "))
  return words
}

type EndedWords = (intent: LandIntent, end: LandEnd) => Map<number, string>
const mergedWords = (intent: LandIntent) => new Map(intent.merged.map((pr) => [pr, "Merged"]))
const ENDED_WORDS: Record<LandEnd["state"], EndedWords> = {
  Landed: (intent) => new Map([...mergedWords(intent), [intent.root, "Landed"]]),
  Held: (intent, end) => new Map([...mergedWords(intent), ...(end.state === "Held" ? [[end.pr, ["Held", end.reason, ...disarmWordsOf(end)].join(" · ")] as const] : [])]),
  Cancelled: mergedWords,
}

/** The words an ended land leaves: `Merged` on each PR it merged — `Landed` on a landed stack's root — and `Held · why` on the PR it could not move past. */
export const endedWordsOf = (intent: LandIntent): Map<number, string> => (intent.end === null ? new Map() : ENDED_WORDS[intent.end.state](intent, intent.end))

export const isLanded = (intent: LandIntent): boolean => intent.members.every((member) => intent.merged.includes(member.pr))

/** How a land that stands ends now, if it does: every PR merged, or the lowest it cannot move past — a closed PR, a refusal, auto merge someone turned off, a gate gone bad. */
export const endOf = (intent: LandIntent, standings: Standing[]): LandEnd | null => {
  if (isLanded(intent)) return { state: "Landed" }
  const held = standings.find((standing) => standing.state === "Held")
  return held === undefined ? null : { state: "Held", pr: held.pr, reason: held.reason }
}

const endReasonOf = (end: LandEnd): string => (end.state === "Held" ? [`#${end.pr} ${end.reason}`, ...disarmWordsOf(end)].join(" · ") : "")

/** A land as PRs publishes it: `Landing` with the lowest PR's words while it stands, else how it ended. */
export const publishedOf = (intent: LandIntent, standings: Standing[]): PrLand => {
  const prs = intent.members.map((member) => member.pr)
  if (intent.end !== null) return { root: intent.root, prs, state: intent.end.state, reason: endReasonOf(intent.end), endedAt: intent.end.at }
  const lead = standings.find((standing) => standing.state !== "Merged")
  return { root: intent.root, prs, state: "Landing", reason: lead === undefined ? "" : `#${lead.pr} ${said(lead)}`, endedAt: null }
}

/** A PR a land merged, as its row stands until Brian clears the land: on the Landed plate, saying Merged, offering nothing but the land's own verbs. */
export const mergedRowOf = (member: LandMember, me: string, land: NonNullable<Row["land"]>): Row => ({
  number: member.pr, title: member.title, url: member.url, author: me, head: "", branch: "", base: "main",
  isMine: true, isDraft: false, isMuted: false, isStopping: false, landing: null, pending: null, waits: [], actionError: null, waitingHours: 0,
  parent: member.parent, stackedOn: member.parent, alsoAsked: [], plate: "landed", laterGroup: null,
  headline: "Merged", headlineTone: "ok", headlineGate: null, press: null, next: null, then: [], gates: [],
  question: null, draft: null, held: null, decision: null, reviewOnDesk: null, isReviewPublic: false, session: null, instruction: null,
  whyNot: { fix: ["merged"], review: ["merged"] }, land,
})

const descendsFrom = (root: number) => (pr: PullRequest): boolean => pr.parent !== null && (pr.parent.gh.number === root || descendsFrom(root)(pr.parent))

type Intake = { intent: LandIntent } | { refusal: string }

/** A land of one PR, or of the stack from it up, as it may be asked now: the PR must be Brian's, open on main at the bottom of its stack, with no gate its row calls bad; every PR above it Brian's too. */
export const intakeOf = (id: string, root: number, isStack: boolean, listed: PullRequest[], me: string, now: number): Intake => {
  const pr = listed.find((candidate) => candidate.gh.number === root)
  if (pr === undefined) return { refusal: `#${root} is not an open pull request PRs reads.` }
  if (pr.parent !== null) return { refusal: `#${root} is stacked on #${pr.parent.gh.number}; land the stack from #${pr.parent.gh.number}.` }
  if (pr.gh.baseRef !== MAIN) return { refusal: `#${root} merges into ${pr.gh.baseRef}, not ${MAIN}.` }
  const refusal = landRefusalOf(pr, me)
  if (refusal !== null) return { refusal: `#${root} cannot land: ${refusal}.` }
  const above = isStack ? stackOrder(listed.filter(descendsFrom(root))) : []
  const theirs = above.find((candidate) => candidate.gh.author !== me)
  if (theirs !== undefined) return { refusal: `#${theirs.gh.number} in the stack is not yours.` }
  const members = [pr, ...above].map((member) => ({ pr: member.gh.number, parent: member.parent?.gh.number ?? null, title: member.gh.title, url: member.gh.url, sessions: sessionsPublishedOf(member.memory) }))
  return { intent: { id, root, members, armed: [], rebasing: [], refused: [], merged: [], closed: [], at: now, end: null } }
}

const FILE_VERSION = 2
export const landsText = (lands: Map<number, LandIntent>): string => JSON.stringify({ version: FILE_VERSION, lands: [...lands.values()] })

const INVALID = "Invalid PR land file."
export const isPr = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0
const isPrs = (value: unknown): value is number[] => Array.isArray(value) && value.every(isPr)
const isMember = (value: unknown): boolean => {
  const member = value as LandMember
  return typeof value === "object" && value !== null && isPr(member.pr) && (member.parent === null || isPr(member.parent)) && typeof member.title === "string" && typeof member.url === "string" &&
    (member.sessions === undefined || (Array.isArray(member.sessions) && member.sessions.every(isPrSession)))
}
const isDisarm = (value: Disarm): boolean =>
  (value.disarmed === undefined || isPrs(value.disarmed)) && (value.stillArmed === undefined || (Array.isArray(value.stillArmed) && value.stillArmed.every(isRefused)))
const END_STATES: readonly LandEnd["state"][] = ["Landed", "Held", "Cancelled"]
const isEnd = (value: unknown): boolean => {
  const end = value as LandEnd & { at: number; pr?: unknown; reason?: unknown }
  if (value === null) return true
  if (typeof value !== "object" || !END_STATES.includes(end.state) || !Number.isFinite(end.at)) return false
  return end.state !== "Held" || (isPr(end.pr) && typeof end.reason === "string" && isDisarm(end))
}
const isArmed = (value: unknown): boolean => typeof value === "object" && value !== null && isPr((value as { pr: unknown }).pr) && Number.isFinite((value as { at: unknown }).at)
const isRefused = (value: unknown): boolean => typeof value === "object" && value !== null && isPr((value as { pr: unknown }).pr) && typeof (value as { why: unknown }).why === "string"
const isIntent = (value: unknown): value is LandIntent => {
  const intent = value as LandIntent
  return typeof value === "object" && value !== null && typeof intent.id === "string" && intent.id !== "" && isPr(intent.root) && Number.isFinite(intent.at) &&
    Array.isArray(intent.members) && intent.members.length > 0 && intent.members.every(isMember) && intent.members[0]!.pr === intent.root &&
    Array.isArray(intent.armed) && intent.armed.every(isArmed) && Array.isArray(intent.refused) && intent.refused.every(isRefused) &&
    isPrs(intent.rebasing) && isPrs(intent.merged) && isPrs(intent.closed) && isEnd(intent.end)
}

export const readLands = (text: string | null): Map<number, LandIntent> => {
  if (text === null) return new Map()
  const value = JSON.parse(text) as { version?: unknown; lands?: unknown }
  if (value.version !== FILE_VERSION || !Array.isArray(value.lands) || !value.lands.every(isIntent)) throw new Error(INVALID)
  return new Map((value.lands as LandIntent[]).map((intent) => [intent.root, intent]))
}
