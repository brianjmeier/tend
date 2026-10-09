import { expect, test } from "bun:test"

import station from "./tend.station"

test("Verify outcome uses the named user action delegated to authorized agents", () => {
  expect(station.actions?.reconcile).toMatchObject({
    access: "user",
    delegable: true,
    title: "Verify an interrupted PR review",
    input: { pr: { type: "number" } },
  })
})
