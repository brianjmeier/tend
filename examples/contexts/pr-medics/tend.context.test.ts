import { expect, test } from "bun:test"
import { join } from "node:path"
import entry from "./tend.context"

// The entry file is a function now, which makes it testable at all: it can be
// called with a stub environment instead of only ever evaluating against the
// machine's real state root.
test("the entry file asks the environment for exactly its own state directory", () => {
  const requested: string[] = []
  const definition = entry({
    stateDirectory: (name) => {
      requested.push(name)
      return join("/stub/state", name)
    },
  })

  expect(definition.id).toBe("pr-medics")
  expect(definition.title).toBe("PR Medics")
  expect(requested).toEqual(["pr-medics"])
})
