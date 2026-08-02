import { expect, test } from "bun:test"
import { Effect } from "effect"
import { prepareContextCommands } from "../../../src/index"
import type {
  ContextPresentation,
  ContextToolkit,
  CreateSessionInput,
} from "../../../src/index"
import { compileBoardDocument } from "../../../src/board"
import { createWorkersContextDefinition } from "./worker-context"
import type { WorkerHarnessAdapter } from "./worker-session"

// This context declares no companion; a call here is a test reaching for
// something it did not mean to, and should say so rather than return a
// convenient nothing.
const unusedCompanion = (): never => {
  throw new Error("companion is unused")
}

test("Workers presents Ready and its action creates one caller-identified generic session", async () => {
  const creates: CreateSessionInput[] = []
  const presentations: ContextPresentation[] = []
  const adapter: WorkerHarnessAdapter = {
    launch: ({ sessionId }) => ({
      executable: "test-harness",
      args: [sessionId],
    }),
  }
  const definition = createWorkersContextDefinition({
    adapter,
    createId: () => "stable-id",
    provisionWorkspace: async () => "/unused/in-this-test",
  })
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

  expect(definition.id).toBe("workers")
  expect(definition.title).toBe("Workers")
  expect(presentations).toHaveLength(1)
  const presentation = presentations[0]
  if (presentation === undefined) throw new Error("presentation was not set")
  expect(presentation.status).toEqual({
    text: "Ready",
    tone: "positive",
  })
  // The region surface is this context's own composition: the affordance's
  // copy and placement live in the components, and the action is the handler
  // they name. Tend renders it; Workers means it.
  expect(presentation.components).toEqual([
    {
      type: "row",
      children: [
        {
          type: "canvas",
          properties: {
            elements: [
              {
                kind: "text",
                x: 12,
                y: 28,
                text: "spin one up — each gets its own workspace",
                size: 14,
                color: "#1a1a1a",
                author: "agent",
              },
            ],
            width: 420,
            height: 100,
          },
        },
        {
          type: "button",
          properties: {
            label: "Start worker",
            actionId: "start-worker",
          },
        },
      ],
    },
  ])
  // The daemon compiles the strip before it renders, so a component the
  // vocabulary does not admit fails at setup rather than showing an empty row.
  expect(
    compileBoardDocument(presentation.components as never).rootComponentId,
  ).toBe("root")
  expect(presentation.actions).toHaveLength(1)
  const action = presentation.actions?.[0]
  if (action === undefined) throw new Error("start action was not set")
  expect(action.id).toBe("start-worker")
  expect(action.label).toBeUndefined()

  await Effect.runPromise(action.run())
  expect(creates).toEqual([
    {
      id: "worker-stable-id",
      contextId: "workers",
      displayName: "worker stable-i",
      launch: {
        executable: "test-harness",
        args: ["worker-stable-id"],
      },
    },
  ])
})

test("Workers exposes a generic create-task command with invocation-stable identity", async () => {
  const creates: CreateSessionInput[] = []
  const launches: unknown[] = []
  const adapter: WorkerHarnessAdapter = {
    launch: (request) => {
      launches.push(request)
      return {
        executable: "test-harness",
        args: [request.sessionId, request.task ?? ""],
      }
    },
  }
  const definition = createWorkersContextDefinition({
    adapter,
    provisionWorkspace: async () => "/unused/in-this-test",
  })
  const prepared = await Effect.runPromise(
    prepareContextCommands(definition.commands ?? []),
  )
  const sessions: ContextToolkit["sessions"] = {
    archive: () => Effect.dieMessage("archive is unused in this test"),
    create: (input) =>
      Effect.sync(() => {
        creates.push(input)
        return {
          id: input.id!,
          attachmentId: "hidden-transport-id",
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
      commandId: "create-task",
      input: { task: "Fix the flaky bridge test." },
      caller: {
        sessionId: callerSessionId,
        currentContextId: "planning",
      },
      invocationId: "pi/tool-call/42",
      toolkit: { sessions, companion: unusedCompanion },
    })

  const first = await Effect.runPromise(invoke())
  const second = await Effect.runPromise(invoke())
  const otherCaller = await Effect.runPromise(invoke("orchestrator-2"))

  expect(prepared.descriptors).toHaveLength(1)
  expect(prepared.descriptors[0]).toMatchObject({
    id: "create-task",
    description: "Delegate a task to a new isolated Workers session.",
  })
  expect(first).toEqual(second)
  expect((otherCaller as Record<string, unknown>).sessionId).not.toBe(
    (first as Record<string, unknown>).sessionId,
  )
  expect(first).toEqual({
    sessionId: expect.stringMatching(/^worker-[a-f0-9]{24}$/),
  })
  expect(Object.keys(first as Record<string, unknown>)).toEqual(["sessionId"])
  expect(creates[0]).toEqual(creates[1])
  expect(launches).toEqual([
    {
      sessionId: creates[0]!.id,
      task: "Fix the flaky bridge test.",
    },
    {
      sessionId: creates[0]!.id,
      task: "Fix the flaky bridge test.",
    },
    {
      sessionId: creates[2]!.id,
      task: "Fix the flaky bridge test.",
    },
  ])
})
