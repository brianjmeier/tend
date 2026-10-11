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

test("Explain work asks only for the PR number", () => {
  expect(station.actions!.explain!.input).toEqual({ pr: { type: "number", description: "The pull request number." } })
})
