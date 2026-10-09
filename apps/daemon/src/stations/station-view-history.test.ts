import { expect, test } from "bun:test"

import { keepRecentStationViews } from "./station-view-history"

test("view history keeps the active immutable version and the newest sixteen", () => {
  const versions = Array.from({ length: 18 }, (_, index) => ({ fingerprint: `view-${index}`, source: `view ${index}` }))
  const kept = keepRecentStationViews(versions, ["view-0"], 16)
  expect(kept.map((version) => version.fingerprint)).toEqual(["view-0", ...versions.slice(2).map((version) => version.fingerprint)])
  expect(kept.find((version) => version.fingerprint === "view-0")?.source).toBe("view 0")
  expect(kept.at(-1)?.source).toBe("view 17")
})
