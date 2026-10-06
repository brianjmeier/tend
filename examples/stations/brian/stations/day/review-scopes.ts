import type { SessionSummary } from "tend"
import { DAY_BOARD_OPERATIONS } from "./day-board-scopes"

export const DAY_REVIEW_REF_KIND = "day-review"

export type ReviewSessionIdentity = Pick<SessionSummary, "id" | "refs">

/** A review marker is authored identity, never a name or display-title match. */
export const isReviewSession = (session: ReviewSessionIdentity): boolean =>
  session.refs?.some((ref) => ref.kind === DAY_REVIEW_REF_KIND) === true

const DAY_REVIEW_READS = ["read", "workers", "actions"] as const
const DAY_REVIEW_PROPOSALS = [
  "proposeBlock",
  "proposeLater",
  "proposeCut",
  "proposeGoal",
  "fileAndSpec",
  "proposeLand",
  "proposeAction",
  "proposeTonight",
] as const
const BACKLOG_READS = ["read", "search"] as const

/** A review session gets its own native board, the reads it needs, and proposals that wait for Brian. */
export const reviewSessionScopesOf = (
  session: ReviewSessionIdentity,
  dayId: string,
  backlogId: string,
): { resources: string[]; operations: string[] }[] => {
  if (!isReviewSession(session)) return []
  return [
    { operations: [...DAY_BOARD_OPERATIONS], resources: ["@tool", session.id] },
    { operations: [`actions.${dayId}.boardPlace`], resources: ["@action"] },
    {
      operations: [
        ...DAY_REVIEW_READS.map((name) => `actions.${dayId}.${name}`),
        ...DAY_REVIEW_PROPOSALS.map((name) => `actions.${dayId}.${name}`),
        ...BACKLOG_READS.map((name) => `actions.${backlogId}.${name}`),
      ],
      resources: ["@action"],
    },
  ]
}
