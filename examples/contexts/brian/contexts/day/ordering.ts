// ordering.ts — the one rule the workers' lane, its foot group and the tree count are ordered by: needs you → a boundary within 15 m → working → back-burner → outside → done, and start order inside a group. A boundary lifts only a planned (working) row. A PR's review state maps onto those states for the rows Day manages — an outside row stays outside — and a PR closed without merging needs you; nothing a model says moves a row. Imports time. No Tend import; nothing here reaches node.

import type { Instant } from "./time"

export type Standing = "working" | "back-burner" | "outside" | "done"
export type ReviewState = "in review" | "changes asked" | "merged" | "closed"
export type LaneGroup = "needs you" | "boundary" | Standing

export type LaneRow = {
  id: string
  standing: Standing
  needsYou: boolean
  edges: Instant[]
  createdAt?: Instant
  review?: ReviewState
  children: LaneRow[]
}

const BOUNDARY_WITHIN = 15 * 60 * 1000
const PRECEDENCE: LaneGroup[] = ["needs you", "boundary", "working", "back-burner", "outside", "done"]
const STANDING_IN: Record<Exclude<ReviewState, "closed">, Standing> = { "in review": "back-burner", "changes asked": "working", merged: "done" }

const doesDayManage = (row: LaneRow): boolean => row.standing !== "outside"

const wasClosedUnmerged = (row: LaneRow): boolean => doesDayManage(row) && row.review === "closed"

const doesAnyoneNeedYou = (row: LaneRow): boolean => row.needsYou || wasClosedUnmerged(row) || row.children.some(doesAnyoneNeedYou)

const hasBoundarySoon = (row: LaneRow, now: Instant): boolean => row.edges.some((edge) => edge >= now && edge - now <= BOUNDARY_WITHIN)

const standingOf = (row: LaneRow): Standing => {
  if (row.review === undefined || row.review === "closed" || !doesDayManage(row)) return row.standing
  return STANDING_IN[row.review]
}

export const laneGroupOf = (row: LaneRow, now: Instant): LaneGroup => {
  if (doesAnyoneNeedYou(row)) return "needs you"
  const standing = standingOf(row)
  if (standing === "working" && hasBoundarySoon(row, now)) return "boundary"
  return standing
}

const byStart = (left: LaneRow, right: LaneRow): number => {
  if (left.createdAt === right.createdAt) return 0
  if (left.createdAt === undefined) return 1
  if (right.createdAt === undefined) return -1
  return left.createdAt - right.createdAt
}

const byId = (left: LaneRow, right: LaneRow): number => {
  if (left.id === right.id) return 0
  return left.id < right.id ? -1 : 1
}

const rankOf = (row: LaneRow, now: Instant): number => PRECEDENCE.indexOf(laneGroupOf(row, now))

export const byLaneOrder =
  (now: Instant) =>
  (left: LaneRow, right: LaneRow): number =>
    rankOf(left, now) - rankOf(right, now) || byStart(left, right) || byId(left, right)

export const orderLane = (rows: LaneRow[], now: Instant): LaneRow[] =>
  rows.map((row) => ({ ...row, children: orderLane(row.children, now) })).sort(byLaneOrder(now))
