// published.ts — what PRs publishes of its pull requests, in lib/pr-items' shape: each open PR's row words, its place in its stack, and the land's words where one stands on it. Every mapping from a row into that shape lives here. Imports lib/pr-items, memory, presentation, view.

import type { PrItem, PrItems, PrStack } from "./lib/pr-items"
import type { PullRequest } from "./memory"
import { PLATE_LABEL } from "./presentation"
import { GATE_LABEL, type Row } from "./view"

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

/** `publishedAt` is when GitHub was last read; a PR's `updatedAt` when its head was pushed, as that read saw it. */
export const prItemsOf = (listed: readonly PullRequest[], rows: readonly Row[], repository: string, publishedAt: number): PrItems => {
  const byNumber = new Map(rows.map((row) => [row.number, row]))
  const items = listed.flatMap((pr): PrItem[] => {
    const row = byNumber.get(pr.gh.number)
    if (row === undefined) return []
    return [{
      number: row.number, repository, title: row.title, url: row.url, reason: reasonOf(row), stack: stackOf(row, byNumber),
      isDraft: pr.gh.isDraft, isAutoMergeOn: pr.gh.isAutoMergeOn, isMine: row.isMine,
      landing: row.land === null ? null : row.land.reason,
      updatedAt: (pr.readAt ?? publishedAt) - pr.gh.headAgeMs,
    }]
  })
  return { repository, publishedAt, items }
}
