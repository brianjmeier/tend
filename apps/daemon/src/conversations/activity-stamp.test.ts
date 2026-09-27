import { expect, test } from "bun:test"

import { activityStampAfter } from "./activity-stamp"

test("each conversation activity transition gets a distinct durable stamp", () => {
  const at = Date.parse("2026-09-27T17:00:00.000Z")
  const first = activityStampAfter(undefined, at)
  const second = activityStampAfter(first, at)
  const third = activityStampAfter(second, at - 1_000)
  expect(first).toBe("2026-09-27T17:00:00.000Z")
  expect(second).toBe("2026-09-27T17:00:00.001Z")
  expect(third).toBe("2026-09-27T17:00:00.002Z")
})
