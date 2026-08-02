import { expect, test } from "bun:test"
import { Effect, Exit } from "effect"
import { prepareContextCommands } from "../../../src/index"
import type { CreateSessionInput, TendToolkit } from "../../../src/index"
import { createReviewersContextDefinition } from "./reviewer-context"

const testExtensions = {
  tend: "/profiles/tend/pi-extension.ts",
}

// This context declares no companion; a call here is a test reaching for
// something it did not mean to, and should say so rather than return a
// convenient nothing.
const unusedCompanion = (): never => {
  throw new Error("companion is unused")
}

test("create-review creates one invocation-stable Reviewers session without leaking transport identity", async () => {
  const creates: CreateSessionInput[] = []
  const definition = createReviewersContextDefinition({
    extensions: testExtensions,
    provisionWorkspace: async () => "/unused/in-this-test",
    sessionRoot: "/var/tend/reviewer-sessions",
  })
  const prepared = await Effect.runPromise(
    prepareContextCommands(definition.commands ?? []),
  )
  const sessions: TendToolkit["sessions"] = {
    archive: () => Effect.dieMessage("archive is unused in this test"),
    create: (input) =>
      Effect.sync(() => {
        creates.push(input)
        return {
          id: input.id!,
          attachmentId: "private-transport-id",
          contextId:
            creates.length === 1 ? input.contextId : "pr-babysitters",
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
  const invoke = (callerSessionId = "orchestrator-1") =>
    prepared.invoke({
      commandId: "create-review",
      input: {
        pr: "michiadas/tend#42",
        instructions: "Focus on concurrency and simplify where possible.",
      },
      caller: {
        sessionId: callerSessionId,
        currentContextId: "planning",
      },
      invocationId: "pi/tool-call/review-42",
      toolkit: { sessions, companion: unusedCompanion },
    })

  const first = await Effect.runPromise(invoke())
  const second = await Effect.runPromise(invoke())
  const otherCaller = await Effect.runPromise(invoke("orchestrator-2"))

  expect(definition.id).toBe("reviewers")
  expect(definition.title).toBe("Reviewers")
  expect(prepared.descriptors).toHaveLength(1)
  expect(prepared.descriptors[0]).toMatchObject({
    id: "create-review",
    description:
      "Delegate a pull request review to a new isolated Reviewers session.",
  })
  expect(first).toEqual(second)
  expect((otherCaller as Record<string, unknown>).sessionId).not.toBe(
    (first as Record<string, unknown>).sessionId,
  )
  expect(first).toEqual({
    sessionId: expect.stringMatching(/^reviewer-[a-f0-9]{24}$/),
  })
  expect(Object.keys(first as Record<string, unknown>).sort()).toEqual([
    "sessionId",
  ])
  expect(creates[0]).toEqual(creates[1])
  expect(creates[0]!.launch.executable).toBe("/usr/bin/env")
  expect(creates[0]!.launch.args).toContain("PI_MODEL_PROFILE=personal-subscription")
  expect(creates[0]!.launch.args).toContain("openai-codex/gpt-5.4")
  expect(creates[0]!.launch.args.at(-1)).toContain(
    "Review pull request michiadas/tend#42.",
  )
  expect(creates[0]!.launch.args.at(-1)).toContain(
    "Focus on concurrency and simplify where possible.",
  )
})

test("create-review rejects an unbounded pull request reference before creating a session", async () => {
  const definition = createReviewersContextDefinition({
    extensions: testExtensions,
    provisionWorkspace: async () => "/unused/in-this-test",
    sessionRoot: "/var/tend/reviewer-sessions",
  })
  const prepared = await Effect.runPromise(
    prepareContextCommands(definition.commands ?? []),
  )
  let createCount = 0
  const sessions: TendToolkit["sessions"] = {
    archive: () => Effect.dieMessage("archive is unused in this test"),
    create: () =>
      Effect.sync(() => {
        createCount += 1
        throw new Error("invalid input reached session creation")
      }),
    inspect: () => Effect.succeed({ revision: 0, sessions: [] }),
    restore: () => Effect.dieMessage("restore is unused in this test"),
    revive: () => Effect.dieMessage("revive is unused in this test"),
    sendInput: () => Effect.dieMessage("sendInput is unused in this test"),
    setDisplayName: () => Effect.dieMessage("setDisplayName is unused in this test"),
    transfer: () => Effect.dieMessage("transfer is unused in this test"),
  }

  const exit = await Effect.runPromiseExit(
    prepared.invoke({
      commandId: "create-review",
      input: { pr: "x".repeat(513) },
      caller: {
        sessionId: "orchestrator-1",
        currentContextId: "planning",
      },
      invocationId: "pi/tool-call/invalid-review",
      toolkit: { sessions, companion: unusedCompanion },
    }),
  )

  expect(Exit.isFailure(exit)).toBe(true)
  if (Exit.isSuccess(exit)) throw new Error("invalid input was accepted")
  expect(exit.cause.toString()).toContain("context-command-input-invalid")
  expect(createCount).toBe(0)
})

test("create-review lets a Reviewer explicitly delegate another review", async () => {
  const definition = createReviewersContextDefinition({
    extensions: testExtensions,
    provisionWorkspace: async () => "/unused/in-this-test",
    sessionRoot: "/var/tend/reviewer-sessions",
  })
  const prepared = await Effect.runPromise(
    prepareContextCommands(definition.commands ?? []),
  )
  let createCount = 0
  const sessions: TendToolkit["sessions"] = {
    archive: () => Effect.dieMessage("archive is unused in this test"),
    create: (input) =>
      Effect.sync(() => {
        createCount += 1
        return {
          id: input.id!,
          attachmentId: "private-transport-id",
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

  const delegated = await Effect.runPromise(
    prepared.invoke({
      commandId: "create-review",
      input: { pr: "michiadas/tend#1" },
      caller: {
        sessionId: "reviewer-parent",
        currentContextId: "reviewers",
      },
      invocationId: "recursive-review",
      toolkit: { sessions, companion: unusedCompanion },
    }),
  )

  expect(delegated).toEqual({
    sessionId: expect.stringMatching(/^reviewer-[a-f0-9]{24}$/),
  })
  expect(createCount).toBe(1)
})

test("onSessionCreate prepares an isolated workspace and preserves the requested profile launch", async () => {
  const provisions: unknown[] = []
  const definition = createReviewersContextDefinition({
    extensions: testExtensions,
    provisionWorkspace: async (request) => {
      provisions.push(request)
      return "/tracked/review-workspace-random"
    },
    sessionRoot: "/var/tend/reviewer-sessions",
  })
  if (definition.onSessionCreate === undefined) {
    throw new Error("Reviewers did not provide onSessionCreate")
  }

  const prepared = await Effect.runPromise(
    definition.onSessionCreate({
      sessionId: "reviewer-42",
      contextId: "reviewers",
      repositoryPath: "/Users/example/tend",
      requestedLaunch: {
        executable: "/usr/bin/env",
        args: ["pi", "review assignment"],
        env: { EXISTING: "preserved" },
      },
    }),
  )

  expect(provisions).toEqual([
    {
      repositoryPath: "/Users/example/tend",
      sessionId: "reviewer-42",
    },
  ])
  expect(prepared).toEqual({
    executable: "/usr/bin/env",
    args: ["pi", "review assignment"],
    env: { EXISTING: "preserved" },
    cwd: "/tracked/review-workspace-random",
  })
})

test("the door asks which PR, and the arrival brief is built from the answer", async () => {
  const intakes: unknown[][] = []
  const inputs: Array<{ sessionId: string; input: string }> = []
  const definition = createReviewersContextDefinition({
    extensions: testExtensions,
    provisionWorkspace: async () => "/unused/in-this-test",
    sessionRoot: "/var/tend/reviewer-sessions",
  })
  const sessions = {
    archive: () => Effect.dieMessage("archive is unused in this test"),
    create: () => Effect.dieMessage("create is unused in this test"),
    inspect: () => Effect.succeed({ revision: 0, sessions: [] }),
    restore: () => Effect.dieMessage("restore is unused in this test"),
    revive: () => Effect.dieMessage("revive is unused in this test"),
    sendInput: (input: { sessionId: string; input: string }) =>
      Effect.sync(() => {
        inputs.push(input)
      }),
    transfer: () => Effect.dieMessage("transfer is unused in this test"),
  } as unknown as TendToolkit["sessions"]

  await Effect.runPromise(
    Effect.scoped(
      definition.setup!({
        sessions,
        run: () => Effect.void,
        setPresentation: () => Effect.void,
        setBoard: () => Effect.void,
        setIntake: (components: readonly unknown[]) =>
          Effect.sync(() => {
            intakes.push([...components])
          }),
      } as never),
    ),
  )

  // "PR" is a word this context wrote; Tend shipped a component list.
  expect(intakes[0]).toEqual([
    {
      type: "text-input",
      properties: { label: "which PR should this one review?", binding: "pr" },
    },
    {
      type: "text-input",
      properties: { label: "anything to focus on?", binding: "instructions" },
    },
  ])

  await Effect.runPromise(
    definition.onSessionArrive!({
      sessionId: "reviewer-42",
      fromContextId: "workers",
      data: { pr: "michiadas/tend#42", instructions: "concurrency" },
      toolkit: { sessions, companion: unusedCompanion },
    }) as Effect.Effect<void, never>,
  )
  // A programmatic arrival brings no answers and is accepted in silence.
  await Effect.runPromise(
    definition.onSessionArrive!({
      sessionId: "reviewer-43",
      fromContextId: "workers",
      toolkit: { sessions, companion: unusedCompanion },
    }) as Effect.Effect<void, never>,
  )

  expect(inputs).toEqual([
    {
      sessionId: "reviewer-42",
      input:
        "Review pull request michiadas/tend#42. Instructions: concurrency",
    },
  ])
})

test("assignments born in the command and at the door reach the region's own view data", async () => {
  const presentations: unknown[] = []
  const definition = createReviewersContextDefinition({
    extensions: testExtensions,
    provisionWorkspace: async () => "/unused/in-this-test",
    sessionRoot: "/var/tend/reviewer-sessions",
  })
  const sessions = {
    archive: () => Effect.dieMessage("archive is unused in this test"),
    create: (input: CreateSessionInput) =>
      Effect.sync(() => ({
        id: input.id!,
        attachmentId: "private-transport-id",
        contextId: input.contextId,
        archived: false,
      })),
    inspect: () => Effect.succeed({ revision: 0, sessions: [] }),
    restore: () => Effect.dieMessage("restore is unused in this test"),
    revive: () => Effect.dieMessage("revive is unused in this test"),
    sendInput: () => Effect.void,
    setDisplayName: () => Effect.dieMessage("setDisplayName is unused in this test"),
    transfer: () => Effect.dieMessage("transfer is unused in this test"),
  } as unknown as TendToolkit["sessions"]

  // The publisher is captured at setup — commands and arrival handlers are
  // not handed `setPresentation`, so this is the one door it can come in
  // through.
  await Effect.runPromise(
    Effect.scoped(
      definition.setup!({
        sessions,
        run: () => Effect.void,
        setPresentation: (presentation: unknown) =>
          Effect.sync(() => {
            presentations.push(presentation)
          }),
        setBoard: () => Effect.void,
        setIntake: () => Effect.void,
      } as never),
    ),
  )

  const prepared = await Effect.runPromise(
    prepareContextCommands(definition.commands ?? []),
  )
  const created = (await Effect.runPromise(
    prepared.invoke({
      commandId: "create-review",
      input: { pr: "michiadas/tend#42" },
      caller: { sessionId: "orchestrator-1", currentContextId: "planning" },
      invocationId: "pi/tool-call/review-42",
      toolkit: { sessions, companion: unusedCompanion },
    }),
  )) as { sessionId: string }

  await Effect.runPromise(
    definition.onSessionArrive!({
      sessionId: "reviewer-arrived",
      fromContextId: "workers",
      data: { pr: "michiadas/tend#7" },
      toolkit: { sessions, companion: unusedCompanion },
    }) as Effect.Effect<void, never>,
  )

  expect(presentations).toEqual([
    // Setup publishes the empty truth so the view starts joined to something.
    { data: { reviews: [] } },
    {
      data: {
        reviews: [{ sessionId: created.sessionId, pr: "michiadas/tend#42" }],
      },
    },
    {
      data: {
        // Rows sort by session id so identical worlds publish identical
        // bytes; the created id is a hash, so the order is computed here the
        // same way rather than guessed.
        reviews: [
          { sessionId: "reviewer-arrived", pr: "michiadas/tend#7" },
          { sessionId: created.sessionId, pr: "michiadas/tend#42" },
        ].sort((left, right) => left.sessionId.localeCompare(right.sessionId)),
      },
    },
  ])

  // The same assignment again says nothing new — publishes dedupe on content.
  await Effect.runPromise(
    prepared.invoke({
      commandId: "create-review",
      input: { pr: "michiadas/tend#42" },
      caller: { sessionId: "orchestrator-1", currentContextId: "planning" },
      invocationId: "pi/tool-call/review-42",
      toolkit: { sessions, companion: unusedCompanion },
    }),
  )
  expect(presentations).toHaveLength(3)
})
