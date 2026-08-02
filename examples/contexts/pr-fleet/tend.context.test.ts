import { expect, test } from "bun:test"
import { join } from "node:path"
import { buildContextViewModule } from "../../../src/context-view"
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

  expect(definition.id).toBe("pr-fleet")
  expect(requested).toEqual(["pr-fleet"])
})

/* The view beside the entry file is the copyable material for this whole
   design, so it is held to the same bar as the context: it has to survive the
   bundler the daemon will actually run it through, with `tend/ui` and React
   left external the way the renderer provides them. A view that only
   typechecks is a view nobody has proved is loadable. */
test("the region's own view builds through the daemon's bundler", async () => {
  const source = await buildContextViewModule(
    join(import.meta.dir, "tend.view.tsx"),
  )

  expect(source).toContain('Symbol.for("tend.view.tend/ui")')
  expect(source).toContain("as default")
  // The workflow's words live in the view and the data, never in what Tend
  // hands it: `bucket` and `merge-ready` mean nothing to the canvas.
  expect(source).toContain("merge-ready")
})
