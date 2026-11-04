import { generationOf, onRoute, type Ledger } from "../rules-engine"
import type { LaneName, PullRequest } from "./memory"

export type OwedFacts = { pr: PullRequest; me: string; ledger: Ledger }

export const routeOf = (number: number, lane: LaneName): string => `pr:${number}:${lane}`

export const receiptsOn = (f: OwedFacts, lane: LaneName) => {
  const route = routeOf(f.pr.gh.number, lane)
  const generation = generationOf(f.ledger, route)
  return onRoute(f.ledger, route).receipts.filter((receipt) => receipt.generation === generation)
}
