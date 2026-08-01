import { expect, test } from "bun:test"
import { join } from "node:path"
import { Effect } from "effect"
import { prepareContextCommands } from "../../../src/index"
import type { CreateSessionInput, TendToolkit } from "../../../src/index"
import entry from "./tend.context"

const unusedCompanion = (): never => {
  throw new Error("companion is unused")
}

// The entry file is a function now, which makes it testable at all: calling it
// with a stub environment proves the definition's paths land under the stub
// root instead of only ever evaluating against the machine's real state root.
test("the entry file hangs reviewer sessions off the environment's reviewers state directory", async () => {
  const requested: string[] = []
  const definition = entry({
    stateDirectory: (name) => {
      requested.push(name)
      return join("/stub/state", name)
    },
  })

  expect(definition.id).toBe("reviewers")
  expect(requested).toEqual(["reviewers"])

  const creates: CreateSessionInput[] = []
  const sessions: TendToolkit["sessions"] = {
    archive: () => Effect.dieMessage("archive is unused in this test"),
    create: (input) =>
      Effect.sync(() => {
        creates.push(input)
        return {
          id: input.id!,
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
  }
  const prepared = await Effect.runPromise(
    prepareContextCommands(definition.commands ?? []),
  )
  await Effect.runPromise(
    prepared.invoke({
      commandId: "create-review",
      input: { pr: "michiadas/tend#42" },
      caller: { sessionId: "orchestrator-1", currentContextId: "planning" },
      invocationId: "pi/tool-call/review-42",
      toolkit: { sessions, companion: unusedCompanion },
    }),
  )

  const args = creates[0]!.launch.args
  const sessionDirectory = args[args.indexOf("--session-dir") + 1]!
  expect(
    sessionDirectory.startsWith(`${join("/stub/state", "reviewers", "sessions")}/id-`),
  ).toBe(true)
})
