import { expect, test } from "bun:test"

import station from "./tend.station"

test("every pull request read is offered to every session", () => {
  for (const name of ["find", "view", "diff", "checkLogs"]) {
    const action = station.actions![name]!
    expect(action.access).toBe("all")
    expect(action.description).toContain(`actions.prs.${name}(`)
    expect(Object.keys(action.input ?? {})).not.toContain("cwd")
  }
  expect(station.actions!.logs!.title).toBe("Read a Worker's log")
})
