import { describe, expect, test } from "bun:test"

import { ToolkitId } from "../../../../packages/protocol/src/index"
import type { Ruled } from "../../../../packages/tend/src/ports"
import { manualClock } from "../../../../packages/world/src/fake"
import { outageGroups, outages } from "./outage"

const SAFETY = ToolkitId.spelled("safety-rules")

const unjudged = (reason: string): readonly Ruled[] => [{ by: SAFETY, ruling: { kind: "review", answer: { kind: "unjudged", reason } } }]

const judged: readonly Ruled[] = [{ by: SAFETY, ruling: { kind: "review", answer: { kind: "refuse", reason: "It deletes the shelf." } } }]

const ruledByRules: readonly Ruled[] = [{ by: SAFETY, ruling: { kind: "allow", reason: "allowed by ls *", words: null } }]

const DOWN = "No reviewer could be started, so the call is refused: the program fern is turned off."

const SILENT = "Its reviewer Moss did not answer within 40 s, so the call is refused."

describe("Safety's reviewer outage on a machine", () => {
  test("a check the review does not judge is trouble naming the machine and the cause, counted from the first, and the newest cause is the one said", () => {
    const clock = manualClock(1_000)
    const watched = outages(clock)
    watched.heard(unjudged(DOWN))
    clock.advance(5_000)
    watched.heard(unjudged(SILENT))
    expect(outageGroups(watched.now(), "Home's machine")).toEqual([
      { kind: "safety", reason: "not judged", subject: "Safety's reviewer on Home's machine", words: `Safety could not judge a call, so it was refused: ${SILENT}`, count: 2, firstSeen: 1_000, lastSeen: 6_000 },
    ])
  })

  test("a check the review judges clears it, and a later one not judged starts it again from that check", () => {
    const clock = manualClock(1_000)
    const watched = outages(clock)
    watched.heard(unjudged(DOWN))
    watched.heard(judged)
    const cleared = outageGroups(watched.now(), "oakbank")
    clock.advance(60_000)
    watched.heard(unjudged(SILENT))
    expect([cleared, outageGroups(watched.now(), "oakbank").map((group) => [group.count, group.firstSeen])]).toEqual([[], [[1, 61_000]]])
  })

  test("a call the rules decide alone, with no review, neither starts nor clears it", () => {
    const watched = outages(manualClock(1_000))
    watched.heard(ruledByRules)
    const before = watched.now()
    watched.heard(unjudged(DOWN))
    watched.heard(ruledByRules)
    expect([before, watched.now()?.count]).toEqual([null, 1])
  })
})
