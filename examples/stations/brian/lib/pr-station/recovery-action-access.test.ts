import { expect, test } from "bun:test"

import station from "../../stations/fixers/tend.station"

test("Explain work asks only for the PR number", () => {
  expect(station.actions!.explain!.input).toEqual({ pr: { type: "number", description: "The pull request number." } })
})
