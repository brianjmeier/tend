// landing.ts — a land Brian asked for: the PRs it lands, bottom first, kept on disk; and where each stands now, read off GitHub's facts and what the land already did. Only a land request opens one: nothing here merges on its own. Imports memory, rules, lanes, view.

import { stackOrder } from "./lanes"
import type { PullRequest } from "./memory"
import { hasGivenUp, isBusy } from "./rules"
import { landRefusalOf } from "./view"

export type LandMember = { pr: number; parent: number | null }
/** `id` is the request that asked it; `armed` when the land turned each PR's auto merge on; `rebasing` the promoted drafts whose rebase it pressed; `refused` a press GitHub or the lane refused, and why. */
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
/* A read that began before the land turned auto merge on cannot show it yet. */
const isArmedAfterRead = (seen: Seen) => {
  const at = armedAt(seen)
  return at !== null && at >= (openOf(seen).readAt ?? 0)
}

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

const said = (standing: Standing): string => [standing.state, standing.reason].filter((part) => part !== "").join(" · ")

/** The land's words on each PR it has yet to merge: the lowest says the stack's — `Landing · #12 next`, or its own when it is held — the others their own. */
export const wordsOf = (standings: Standing[]): Map<number, string> => {
  const left = standings.filter((standing) => standing.state !== "Merged")
  const [lead, next] = left
  const words = new Map(left.map((standing) => [standing.pr, said(standing)]))
  if (lead !== undefined && lead.state !== "Held") words.set(lead.pr, ["Landing", ...(lead.state === "Merging" ? [] : [said(lead)]), ...(next === undefined ? [] : [`#${next.pr} next`])].join(" · "))
  return words
}

export const isLanded = (intent: LandIntent): boolean => intent.members.every((member) => intent.merged.includes(member.pr))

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
  const members = [pr, ...above].map((member) => ({ pr: member.gh.number, parent: member.parent?.gh.number ?? null }))
  return { intent: { id, root, members, armed: [], rebasing: [], refused: [], merged: [], closed: [], at: now } }
}

const FILE_VERSION = 1
export const landsText = (lands: Map<number, LandIntent>): string => JSON.stringify({ version: FILE_VERSION, lands: [...lands.values()] })

const INVALID = "Invalid PR land file."
const isPr = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0
const isPrs = (value: unknown): value is number[] => Array.isArray(value) && value.every(isPr)
const isMember = (value: unknown): boolean => typeof value === "object" && value !== null && isPr((value as LandMember).pr) && ((value as LandMember).parent === null || isPr((value as LandMember).parent))
const isArmed = (value: unknown): boolean => typeof value === "object" && value !== null && isPr((value as { pr: unknown }).pr) && Number.isFinite((value as { at: unknown }).at)
const isRefused = (value: unknown): boolean => typeof value === "object" && value !== null && isPr((value as { pr: unknown }).pr) && typeof (value as { why: unknown }).why === "string"
const isIntent = (value: unknown): value is LandIntent => {
  const intent = value as LandIntent
  return typeof value === "object" && value !== null && typeof intent.id === "string" && intent.id !== "" && isPr(intent.root) && Number.isFinite(intent.at) &&
    Array.isArray(intent.members) && intent.members.length > 0 && intent.members.every(isMember) && intent.members[0]!.pr === intent.root &&
    Array.isArray(intent.armed) && intent.armed.every(isArmed) && Array.isArray(intent.refused) && intent.refused.every(isRefused) &&
    isPrs(intent.rebasing) && isPrs(intent.merged) && isPrs(intent.closed)
}

export const readLands = (text: string | null): Map<number, LandIntent> => {
  if (text === null) return new Map()
  const value = JSON.parse(text) as { version?: unknown; lands?: unknown }
  if (value.version !== FILE_VERSION || !Array.isArray(value.lands) || !value.lands.every(isIntent)) throw new Error(INVALID)
  return new Map((value.lands as LandIntent[]).map((intent) => [intent.root, intent]))
}
