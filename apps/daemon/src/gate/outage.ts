import type { Reviewed, Ruled } from "../../../../packages/tend/src/ports"
import type { Clock } from "../../../../packages/world/src/index"
import type { LogGroup } from "../diagnostics/index"

export type Outage = { readonly cause: string; readonly count: number; readonly firstSeen: number; readonly lastSeen: number }

export type Outages = { heard(ruled: readonly Ruled[]): void; now(): Outage | null }

const answersOf = (ruled: readonly Ruled[]): readonly Reviewed[] => ruled.flatMap(({ ruling }) => (ruling.kind === "review" ? [ruling.answer] : []))

export const outages = (clock: Pick<Clock, "now">): Outages => {
  let held: Outage | null = null
  return {
    heard: (ruled) => {
      const answers = answersOf(ruled)
      const unjudged = answers.find((answer) => answer.kind === "unjudged")
      if (unjudged !== undefined) {
        const now = clock.now()
        held = { cause: unjudged.reason, count: (held?.count ?? 0) + 1, firstSeen: held?.firstSeen ?? now, lastSeen: now }
        return
      }
      if (answers.length > 0) held = null
    },
    now: () => held,
  }
}

export const outageGroups = (outage: Outage | null, machine: string): readonly LogGroup[] =>
  outage === null
    ? []
    : [{ kind: "safety", reason: "not judged", subject: `Safety's reviewer on ${machine}`, words: `Safety could not judge a call, so it was refused: ${outage.cause}`, count: outage.count, firstSeen: outage.firstSeen, lastSeen: outage.lastSeen }]
