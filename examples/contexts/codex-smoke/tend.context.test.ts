import { expect, test } from "bun:test"
import { join } from "node:path"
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
test("the entry file scopes codex sessions to a clone inside the environment's codex-smoke state directory", async () => {
  const requested: string[] = []
  const definition = entry({
    stateDirectory: (name) => {
      requested.push(name)
      return join("/stub/state", name)
    },
  })

  expect(definition.id).toBe("codex-smoke")
  expect(requested).toEqual(["codex-smoke"])

  const creates: CreateSessionInput[] = []
  const presentations: ContextPresentation[] = []
  const toolkit: ContextToolkit = {
    sessions: {
      archive: () => Effect.dieMessage("archive is unused in this test"),
      create: (input) =>
        Effect.sync(() => {
          creates.push(input)
          return {
            id: "codex-session-1",
            attachmentId: "test-attachment",
            contextId: input.contextId,
            archived: false,
          }
        }),
      inspect: () => Effect.succeed({ revision: 0, sessions: [] }),
      restore: () => Effect.dieMessage("restore is unused in this test"),
      revive: () => Effect.dieMessage("revive is unused in this test"),
      sendInput: () => Effect.dieMessage("sendInput is unused in this test"),
      setDisplayName: () =>
        Effect.succeed({
          id: "codex-session-1",
          attachmentId: "test-attachment",
          contextId: "codex-smoke",
          archived: false,
        }),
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
    setBoard: () => Effect.void,
    setIntake: () => Effect.dieMessage("setIntake is unused in this test"),
  }

  await Effect.runPromise(Effect.scoped(definition.setup!(toolkit)))
  const startSession = presentations[0]?.actions?.find(
    ({ id }) => id === "start-session",
  )
  await Effect.runPromise(Effect.scoped(startSession!.run()))

  // The launch working directory is the clone the entry file placed inside
  // the context's own state directory.
  expect(creates[0]!.launch.cwd).toBe(
    join("/stub/state", "codex-smoke", "repo"),
  )
})
