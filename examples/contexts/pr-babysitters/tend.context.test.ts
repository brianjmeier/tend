import { expect, test } from "bun:test"
import { join } from "node:path"
import entry from "./tend.context"

// The entry file is a function now, which makes it testable at all: it can be
// called with a stub environment instead of only ever evaluating against the
// machine's real state root.
test("the entry file names its own state and the WORKERS context's state at the front door", () => {
  const requested: string[] = []
  const definition = entry({
    stateDirectory: (name) => {
      requested.push(name)
      return join("/stub/state", name)
    },
  })

  expect(definition.id).toBe("pr-babysitters")
  // Two names, deliberately: the manifest read into state/workers is this
  // context's actual job (PR → worker session → clone), and the entry file is
  // where that cross-context dependency must be visible.
  expect([...requested].sort()).toEqual(["pr-babysitters", "workers"])
})
