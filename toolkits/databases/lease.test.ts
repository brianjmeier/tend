import { describe, expect, test } from "bun:test"

import { dueToLeave, leasesOf } from "./lease"

describe("a leaving lease kept by a build from before removals were counted", () => {
  test("is read as never tried, so its removal is due at once", () => {
    const kept = { tendy: "t-1", needs: "db", wanted: "d1", built: null, block: 0, workdir: "/databases/t-1", envFile: null, usedAt: 0, touchedAt: 0, kept: false, asking: null, askedTimes: 0, sparedUntil: 0, state: { kind: "leaving" } }
    const lease = leasesOf({ "t-1": kept })["t-1"]!
    expect([lease.state, dueToLeave(lease, 0)]).toEqual([{ kind: "leaving", tried: 0, nextAt: 0, why: null }, true])
  })
})
