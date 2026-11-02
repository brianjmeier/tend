import { engineFor, type Shown } from "./lib/rules-engine"
import { isFollowupTitle } from "./lib/item-shapes"
import type { BuildShape } from "./briefs"
import type { Ticket } from "./sources/contract"

const small = engineFor<Ticket>()
const FOLLOW_UP_LABEL = "follow-up"
const isFollowUp = small.check("isFollowUp", "Its title does not start \"[Follow-up from\" and it has no follow-up label.", (ticket) =>
  isFollowupTitle(ticket.title) || ticket.labels.some((label) => label.toLowerCase() === FOLLOW_UP_LABEL))
const isUnestimated = small.check("isUnestimated", "It has an estimate.", (ticket) => ticket.estimate === null)
const isEstimatedOne = small.check("isEstimatedOne", "Its estimate is above 1.", (ticket) => ticket.estimate !== null && ticket.estimate <= 1)

const SHAPE = small.table<BuildShape>([
  small.branch("follow-up", [isFollowUp], () => "batch"),
  small.branch("unestimated", [isUnestimated], () => "batch"),
  small.branch("estimate 1", [isEstimatedOne], () => "batch"),
], small.otherwise("own", () => "own"))

/** A small ticket — a follow-up, or one estimated 1 or not at all — queues to a batch Worker; any other gets its own. */
export const buildShapeOf = (ticket: Ticket): Shown<BuildShape> => small.show(SHAPE, ticket)

export const NO_PROJECT = "no project"

export const batchOf = (ticket: Ticket, shape: BuildShape): { project: string } | null =>
  shape === "batch" ? { project: ticket.project?.id ?? NO_PROJECT } : null
