import { expect, test } from "bun:test"
import { dirname, join } from "node:path"
import { Effect } from "effect"
import type {
  ContextPresentation,
  ContextToolkit,
  CreateSessionInput,
} from "../../../src/index"
import entry from "./tend.context"

// The entry file is a function now, which makes it testable at all: calling it
// with a stub environment proves the definition's paths land under the stub
// root instead of only ever evaluating against the machine's real state root.
test("the entry file hangs worker sessions off the environment's workers state directory", async () => {
  const requested: string[] = []
  const definition = entry({
    stateDirectory: (name) => {
      requested.push(name)
      return join("/stub/state", name)
    },
  })

  expect(definition.id).toBe("workers")
  // One name; sessions/ and workspaces/ beneath it are this context's own
  // layout, joined in the entry file.
  expect(requested).toEqual(["workers"])

  const creates: CreateSessionInput[] = []
  const presentations: ContextPresentation[] = []
  const toolkit: ContextToolkit = {
    sessions: {
      archive: () => Effect.dieMessage("archive is unused in this test"),
      create: (input) =>
        Effect.sync(() => {
          creates.push(input)
          return {
            id: input.id ?? "unexpected-generated-id",
            attachmentId: "test-attachment",
            contextId: input.contextId,
            archived: false,
          }
        }),
      inspect: () => Effect.succeed({ revision: 0, sessions: [] }),
      restore: () => Effect.dieMessage("restore is unused in this test"),
      revive: () => Effect.dieMessage("revive is unused in this test"),
      sendInput: () => Effect.dieMessage("sendInput is unused in this test"),
      setDisplayName: () => Effect.dieMessage("setDisplayName is unused in this test"),
      transfer: () => Effect.dieMessage("transfer is unused in this test"),
    },
    companion: () => ({
      consult: () => Effect.dieMessage("companion is unused in this test"),
      dispatch: () => Effect.dieMessage("companion is unused in this test"),
    }),
    run: (effect) => Effect.forkScoped(effect).pipe(Effect.asVoid),
    setPresentation: (presentation) =>
      Effect.sync(() => {
        presentations.push(presentation)
      }),
    setBoard: () => Effect.dieMessage("setBoard is unused in this test"),
    setIntake: () => Effect.dieMessage("setIntake is unused in this test"),
  }

  await Effect.runPromise(Effect.scoped(definition.setup!(toolkit)))
  const startWorker = presentations[0]?.actions?.find(
    ({ id }) => id === "start-worker",
  )
  await Effect.runPromise(Effect.scoped(startWorker!.run()))

  const args = creates[0]!.launch.args
  const sessionDirectory = args[args.indexOf("--session-dir") + 1]!
  expect(dirname(sessionDirectory)).toBe(
    join("/stub/state", "workers", "sessions"),
  )
})
