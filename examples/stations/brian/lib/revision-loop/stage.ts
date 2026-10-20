import { engineFor } from "../rules-engine/table"
import { MAX_ROUNDS } from "./rounds"

export type Stage = "asking" | "reviewing" | "out-of-rounds" | "revising" | "approved" | "waiting"

export type LoopFacts = {
  readonly hasQuestion: boolean
  readonly isReviewing: boolean
  readonly hasFindings: boolean
  readonly isApproved: boolean
  readonly rounds: number
}

const loop = engineFor<LoopFacts>()
const hasFindings = loop.check("hasFindings", "no findings stand", (f) => f.hasFindings)

const STAGES = loop.table<Stage>([
  loop.branch("asking", [loop.check("hasQuestion", "no question open", (f) => f.hasQuestion)], () => "asking"),
  loop.branch("reviewing", [loop.check("isReviewing", "no reviewer running", (f) => f.isReviewing)], () => "reviewing"),
  loop.branch("out-of-rounds", [hasFindings, loop.check("isOutOfRounds", "rounds are left", (f) => f.rounds >= MAX_ROUNDS)], () => "out-of-rounds"),
  loop.branch("revising", [hasFindings], () => "revising"),
  loop.branch("approved", [loop.check("isApproved", "not approved", (f) => f.isApproved)], () => "approved"),
], loop.otherwise("waiting", () => "waiting"))

export const stageOf = (facts: LoopFacts): Stage => loop.show(STAGES, facts).value
