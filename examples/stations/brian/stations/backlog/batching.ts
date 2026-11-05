import { engineFor, type Shown } from "./lib/rules-engine"
import { isFollowupTitle } from "./lib/item-shapes"
import { FOLLOW_UP_BATCH_LABEL } from "./follow-up-queue"
import type { BuildShape } from "./briefs"
import type { Ticket } from "./sources/contract"

/** How a ticket builds: as a BuildShape, or `collect` for a follow-up, which the follow-up queue gathers onto a collecting ticket instead. */
export type BuildRoute = BuildShape | "collect"

const small = engineFor<Pick<Ticket, "title" | "labels" | "estimate">>()
const FOLLOW_UP_LABEL = "follow-up"
const hasLabel = (ticket: Pick<Ticket, "labels">, wanted: string) => ticket.labels.some((label) => label.toLowerCase() === wanted)
const isCollecting = small.check("isCollecting", `It has no ${FOLLOW_UP_BATCH_LABEL} label.`, (ticket) => hasLabel(ticket, FOLLOW_UP_BATCH_LABEL))
const isFollowUp = small.check("isFollowUp", "Its title does not start \"[Follow-up from\" and it has no follow-up label.", (ticket) =>
  isFollowupTitle(ticket.title) || hasLabel(ticket, FOLLOW_UP_LABEL))
const isUnestimated = small.check("isUnestimated", "It has an estimate.", (ticket) => ticket.estimate === null)
const isEstimatedOne = small.check("isEstimatedOne", "Its estimate is above 1.", (ticket) => ticket.estimate !== null && ticket.estimate <= 1)

const SHAPE = small.table<BuildRoute>([
  small.branch("collecting ticket", [isCollecting], () => "queue"),
  small.branch("follow-up", [isFollowUp], () => "collect"),
  small.branch("unestimated", [isUnestimated], () => "batch"),
  small.branch("estimate 1", [isEstimatedOne], () => "batch"),
], small.otherwise("own", () => "own"))

/** A collecting ticket builds on the batch path; a follow-up goes to the queue; another small ticket — estimated 1 or not at all — queues to a batch Worker; any other gets its own. */
export const buildShapeOf = (ticket: Pick<Ticket, "title" | "labels" | "estimate">): Shown<BuildRoute> => small.show(SHAPE, ticket)

/** A follow-up started by hand — one held for a decision — builds as its own ticket. */
const SHAPE_OF_ROUTE: Readonly<Record<BuildRoute, BuildShape>> = { own: "own", batch: "batch", queue: "queue", collect: "own" }
export const shapeOf = (route: BuildRoute): BuildShape => SHAPE_OF_ROUTE[route]

export const NO_PROJECT = "no project"

const BATCHED: readonly BuildShape[] = ["batch", "queue"]
export const batchOf = (ticket: Ticket, shape: BuildShape): { project: string } | null =>
  BATCHED.includes(shape) ? { project: ticket.project?.id ?? NO_PROJECT } : null
