
import type { PrItem, PrItems, PrLand, PrSession, PrStack } from "./lib/pr-items"
import type { ClosedFacts } from "./facts"
import { sessionsOf, type Memory, type PullRequest } from "./memory"
import { PLATE_LABEL } from "./presentation"
import { GATE_LABEL, isMergedRow, type Row } from "./view"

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

const landStacksOf = (lands: readonly PrLand[]): Map<number, PrStack> =>
  new Map(lands.flatMap((land) => land.prs.map((pr, position) => [pr, { root: land.root, position, parent: position === 0 ? null : land.prs[position - 1]! }] as const)))

export const sessionsPublishedOf = (memory: Memory): PrSession[] =>
  sessionsOf(memory)
    .filter(([, session]) => session.id !== "")
    .sort(([, a], [, b]) => Number(b.running) - Number(a.running) || b.lastActiveAt - a.lastActiveAt)
    .map(([lane, session]) => ({ lane, sessionId: session.id, isAlive: session.running }))

const sessionsFieldOf = (pr: PullRequest | undefined, kept: PrSession[] | undefined): Pick<PrItem, "sessions"> => {
  if (pr !== undefined) return { sessions: sessionsPublishedOf(pr.memory) }
  return kept === undefined ? {} : { sessions: kept }
}

export type ClosedItem = { gh: ClosedFacts; isMine: boolean; sessions: PrSession[]; landing: string | null }

const CLOSED_REASON = "Closed"

const closedItemOf = (repository: string) => (closed: ClosedItem): PrItem => ({
  number: closed.gh.number, repository, title: closed.gh.title, url: closed.gh.url, reason: CLOSED_REASON, stack: { root: closed.gh.number, position: 0, parent: null },
  isDraft: closed.gh.isDraft, isMerged: false, isClosed: true, isAutoMergeOn: false, isMine: closed.isMine, landing: closed.landing, updatedAt: closed.gh.closedAt, sessions: closed.sessions,
})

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
