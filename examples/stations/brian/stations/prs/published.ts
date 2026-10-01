// published.ts — what PRs publishes of its pull requests, in lib/pr-items' shape: each open PR's row words, its place in its stack, the lane sessions it holds on it, and the land's words where one holds it; each PR a kept land merged, with the lane sessions the land kept of it, until Brian clears it; each PR closed without merging lately, as Closed; and every land it keeps. Every mapping from a row into that shape lives here. Imports facts, lib/pr-items, memory, presentation, view.

import type { PrItem, PrItems, PrLand, PrSession, PrStack } from "./lib/pr-items"
import type { ClosedFacts } from "./facts"
import { sessionsOf, type Memory, type PullRequest } from "./memory"
import { PLATE_LABEL } from "./presentation"
import { GATE_LABEL, isMergedRow, type Row } from "./view"

/** The row's words as its line prints them: the gate's name before the headline, the plate's name where the headline says nothing. */
export const reasonOf = (row: Row): string => {
  if (row.headline === "") return PLATE_LABEL[row.plate]
  return row.headlineGate === null ? row.headline : `${GATE_LABEL[row.headlineGate]} · ${row.headline}`
}

const stackOf = (row: Row, byNumber: Map<number, Row>): PrStack => {
  let root = row
  let position = 0
  while (root.stackedOn !== null && byNumber.has(root.stackedOn)) {
    root = byNumber.get(root.stackedOn)!
    position += 1
  }
  return { root: root.number, position, parent: row.stackedOn }
}

/* A PR a land holds stands in the land's stack, bottom first, each on the one before it, while the land is kept: GitHub moves a child onto main once the PR below merged, and the stack would otherwise fall apart under its reader. */
const landStacksOf = (lands: readonly PrLand[]): Map<number, PrStack> =>
  new Map(lands.flatMap((land) => land.prs.map((pr, position) => [pr, { root: land.root, position, parent: position === 0 ? null : land.prs[position - 1]! }] as const)))

/* A session asked for through a handle has no id until the daemon names it: there is nothing yet to open. */
export const sessionsPublishedOf = (memory: Memory): PrSession[] =>
  sessionsOf(memory)
    .filter(([, session]) => session.id !== "")
    .sort(([, a], [, b]) => Number(b.running) - Number(a.running) || b.lastActiveAt - a.lastActiveAt)
    .map(([lane, session]) => ({ lane, sessionId: session.id, isAlive: session.running }))

const sessionsFieldOf = (pr: PullRequest | undefined, kept: PrSession[] | undefined): Pick<PrItem, "sessions"> => {
  if (pr !== undefined) return { sessions: sessionsPublishedOf(pr.memory) }
  return kept === undefined ? {} : { sessions: kept }
}

/** A PR closed without merging, as the store hands it over: GitHub's facts, whether it is Brian's, the lane sessions PRs remembers on it, and a land's words on it. */
export type ClosedItem = { gh: ClosedFacts; isMine: boolean; sessions: PrSession[]; landing: string | null }

const CLOSED_REASON = "Closed"

const closedItemOf = (repository: string) => (closed: ClosedItem): PrItem => ({
  number: closed.gh.number, repository, title: closed.gh.title, url: closed.gh.url, reason: CLOSED_REASON, stack: { root: closed.gh.number, position: 0, parent: null },
  isDraft: closed.gh.isDraft, isMerged: false, isClosed: true, isAutoMergeOn: false, isMine: closed.isMine, landing: closed.landing, updatedAt: closed.gh.closedAt, sessions: closed.sessions,
})

/** `publishedAt` is when GitHub was last read; an open PR's `updatedAt` when its head was pushed, as that read saw it, a merged one's that read. A merged PR's sessions are the ones its land kept from when it was last read open, `landSessions`; none where the land kept none. */
export const prItemsOf = (listed: readonly PullRequest[], rows: readonly Row[], repository: string, publishedAt: number, lands: readonly PrLand[], landSessions: ReadonlyMap<number, PrSession[]> = new Map(), closed: readonly ClosedItem[] = []): PrItems => {
  const byNumber = new Map(rows.map((row) => [row.number, row]))
  const open = new Map(listed.map((pr) => [pr.gh.number, pr]))
  const landStacks = landStacksOf(lands)
  const itemOf = (row: Row, pr: PullRequest | undefined): PrItem => ({
    number: row.number, repository, title: row.title, url: row.url, reason: reasonOf(row), stack: landStacks.get(row.number) ?? stackOf(row, byNumber),
    isDraft: row.isDraft, isMerged: pr === undefined, isClosed: false, isAutoMergeOn: pr !== undefined && pr.gh.isAutoMergeOn, isMine: row.isMine,
    landing: row.land === null ? null : row.land.reason,
    updatedAt: pr === undefined ? publishedAt : (pr.readAt ?? publishedAt) - pr.gh.headAgeMs,
    ...sessionsFieldOf(pr, landSessions.get(row.number)),
  })
  const items = rows.flatMap((row): PrItem[] => {
    const pr = open.get(row.number)
    if (pr === undefined && !isMergedRow(row)) return []
    return [itemOf(row, pr)]
  })
  const listedNumbers = new Set(items.map((item) => item.number))
  const closedItems = closed.filter((each) => !listedNumbers.has(each.gh.number)).map(closedItemOf(repository))
  return { repository, publishedAt, items: [...items, ...closedItems], lands: [...lands] }
}
