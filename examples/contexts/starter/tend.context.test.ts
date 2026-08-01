import { expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Effect } from "effect"
// A test is not bundled into a context, so it reaches the daemon side by
// relative import — the same split every example here uses. The context's own
// source may only name what `tend` exports.
import { decodeContextDefinition } from "../../../src/context"
import {
  buildContextModule,
  loadContextModule,
} from "../../../src/context-module"
import { prepareContextCommands } from "../../../src/index"
import type {
  ContextPresentation,
  ContextToolkit,
  CreateSessionInput,
} from "../../../src/index"
import type { SetSessionDisplayNameInput } from "../../../src/session"
import entry from "./tend.context"

/* Records what the starter asked Tend to do rather than doing any of it: the
   whole surface is one launch, one action and one command, and all three are
   things an author copying this directory is about to change. */
const recordingToolkit = () => {
  const creates: CreateSessionInput[] = []
  const names: SetSessionDisplayNameInput[] = []
  const presentations: ContextPresentation[] = []
  const toolkit: ContextToolkit = {
    sessions: {
      archive: () => Effect.dieMessage("archive is unused in this test"),
      create: (input) =>
        Effect.sync(() => {
          creates.push(input)
          return {
            id: input.id ?? `starter-${creates.length}`,
            attachmentId: "test-attachment",
            contextId: input.contextId,
            archived: false,
          }
        }),
      inspect: () => Effect.succeed({ revision: 0, sessions: [] }),
      restore: () => Effect.dieMessage("restore is unused in this test"),
      revive: () => Effect.dieMessage("revive is unused in this test"),
      sendInput: () => Effect.dieMessage("sendInput is unused in this test"),
      setDisplayName: (input) =>
        Effect.sync(() => {
          names.push(input)
          return {
            id: input.sessionId,
            attachmentId: "test-attachment",
            contextId: "starter",
            archived: false,
          }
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
    setBoard: () => Effect.dieMessage("setBoard is unused in this test"),
    setIntake: () => Effect.dieMessage("setIntake is unused in this test"),
  }
  return { toolkit, creates, names, presentations }
}

const plainLoginShell = {
  executable: "/usr/bin/env",
  args: ["bash", "-l"],
}

test("the button on the region opens a plain login shell in this context", async () => {
  const { toolkit, creates, presentations } = recordingToolkit()

  await Effect.runPromise(Effect.scoped(entry.setup!(toolkit)))

  // The surface an author edits first: a status and one labelled button, whose
  // actionId is what the action below answers to.
  expect(presentations).toHaveLength(1)
  expect(presentations[0]?.components).toEqual([
    { type: "button", properties: { label: "Open shell", actionId: "open-shell" } },
  ])
  const openShell = presentations[0]?.actions?.find(
    ({ id }) => id === "open-shell",
  )
  await Effect.runPromise(Effect.scoped(openShell!.run()))

  expect(creates).toHaveLength(1)
  expect(creates[0]?.contextId).toBe("starter")
  expect(creates[0]?.launch).toEqual(plainLoginShell)
})

test("the command opens the same shell for an agent, and names the session it made", async () => {
  const { toolkit, creates, names } = recordingToolkit()

  const prepared = await Effect.runPromise(
    prepareContextCommands(entry.commands ?? []),
  )
  const result = await Effect.runPromise(
    prepared.invoke({
      commandId: "open-shell",
      input: { name: "scratch" },
      caller: { sessionId: "orchestrator-1", currentContextId: "starter" },
      invocationId: "pi/tool-call/open-shell-1",
      toolkit,
    }),
  )

  // Same launch as the button — one shell, offered on two rails.
  expect(creates[0]?.launch).toEqual(plainLoginShell)
  expect(names).toEqual([{ sessionId: "starter-1", displayName: "scratch" }])
  expect(result).toEqual({ sessionId: "starter-1" })
})

test("the command refuses a name it should not put on a session", async () => {
  const { toolkit, creates } = recordingToolkit()

  const prepared = await Effect.runPromise(
    prepareContextCommands(entry.commands ?? []),
  )
  for (const name of ["", "  padded  ", "x".repeat(81)]) {
    const exit = await Effect.runPromiseExit(
      prepared.invoke({
        commandId: "open-shell",
        input: { name },
        caller: { sessionId: "orchestrator-1", currentContextId: "starter" },
        invocationId: "pi/tool-call/open-shell-bad",
        toolkit,
      }),
    )
    expect(exit._tag).toBe("Failure")
  }
  // A refused call never reaches the session API, so a bad tool call cannot
  // leave a shell behind.
  expect(creates).toEqual([])
})

/* The rest of this file exercises the starter's parts. This one proves the
   thing the directory actually promises: that copying it into
   `~/.config/tend/contexts/` produces a context the daemon can load. It bundles
   `tend.context.ts` through the daemon's own builder, so a value imported from
   `tend` that the context surface does not export shows up here rather than as
   a bare "context build failed" on somebody's region. */
test("the shipped starter builds and loads the way the daemon loads it", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-starter-"))
  try {
    const artifact = await buildContextModule(
      join(import.meta.dir, "tend.context.ts"),
    )
    const artifactPath = join(directory, "context.mjs")
    await Bun.write(artifactPath, artifact)
    const loaded = await loadContextModule(artifactPath)
    const definition = await Effect.runPromise(
      decodeContextDefinition(loaded.default),
    )

    expect(definition.id).toBe("starter")
    expect(definition.title).toBe("Starter")
    expect(definition.commands?.map((command) => command.id)).toEqual([
      "open-shell",
    ])
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
