import { expect, test } from "bun:test"
import { join } from "node:path"
import entry from "./tend.context"

// The entry file is a function, which makes it testable at all: it can be
// called with a stub environment instead of only ever evaluating against the
// machine's real state root.
test("the entry file hangs the simulated feed off the planner's own state directory", () => {
  const requested: string[] = []
  const definition = entry({
    stateDirectory: (name) => {
      requested.push(name)
      return join("/stub/state", name)
    },
  })

  expect(definition.id).toBe("planner")
  expect(definition.title).toBe("Planner")
  expect(requested).toEqual(["planner"])
})
