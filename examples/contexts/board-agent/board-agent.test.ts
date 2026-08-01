import { expect, test } from "bun:test"
import { Effect, Exit } from "effect"
// A test is not bundled into a context, so it reaches the daemon side by
// relative import — the same split every example here uses. The context's own
// source may only name what `tend` exports.
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { prepareContextCommands } from "../../../src/index"
import {
  buildContextModule,
  loadContextModule,
} from "../../../src/context-module"
import { decodeContextDefinition } from "../../../src/context"
import type {
  CompanionDefinition,
  CompanionHandle,
  ContextRuntimeToolkit,
  SessionApi,
} from "../../../src/index"
import {
  boardAgentBasePrompt,
  boardAgentCommand,
  boardAgentFor,
  boardAgentSkills,
} from "./board-agent"

const unusedSessionOperation = () =>
  Effect.dieMessage("session operation is unused")

const sessions: SessionApi = {
  archive: unusedSessionOperation,
  create: unusedSessionOperation,
  inspect: unusedSessionOperation,
  restore: unusedSessionOperation,
  revive: unusedSessionOperation,
  sendInput: unusedSessionOperation,
  setDisplayName: unusedSessionOperation,
  transfer: unusedSessionOperation,
}

/* Records what the context asked for rather than what a companion would answer:
   the pattern's whole surface is the definition it declares and the input it
   sends, and both are things an author copying this file will change. */
const recordingToolkit = (
  onDispatch: (input: unknown) => Effect.Effect<void, never> = () => Effect.void,
) => {
  const declared: CompanionDefinition[] = []
  const dispatched: unknown[] = []
  const consulted: unknown[] = []
  const toolkit: ContextRuntimeToolkit = {
    sessions,
    companion: (definition: CompanionDefinition) => {
      declared.push(definition)
      const handle: CompanionHandle = {
        consult: (input) =>
          Effect.sync(() => {
            consulted.push(input)
            return { value: { drawn: "a plan" }, text: '{"drawn":"a plan"}' }
          }),
        dispatch: (input) =>
          Effect.suspend(() => {
            dispatched.push(input)
            return onDispatch(input)
          }),
      }
      return handle
    },
  }
  return { toolkit, declared, dispatched, consulted }
}

const invoke = (
  toolkit: ContextRuntimeToolkit,
  input: unknown,
  sessionId = "worker-1",
) =>
  prepareContextCommands([boardAgentCommand()]).pipe(
    Effect.flatMap((prepared) =>
      prepared.invoke({
        commandId: "board",
        input,
        caller: { sessionId, currentContextId: "board-agent" },
        invocationId: "pi/tool-call/board-1",
        toolkit,
      }),
    ),
  )

test("the board tool hands a session's own words to a companion beside it", async () => {
  const { toolkit, declared, dispatched } = recordingToolkit()

  const result = await Effect.runPromise(
    invoke(toolkit, {
      intent: "two of five files migrated; the enum is the tricky one",
    }),
  )

  expect(result).toEqual({ queued: true })
  // Beside *the calling session*, which is what makes the board per-session.
  expect(declared).toHaveLength(1)
  expect(declared[0]?.sessionId).toBe("worker-1")
  expect(declared[0]?.id).toBe("board-agent")
  expect(declared[0]?.capabilities).toEqual(["board"])
  // The agent's own words travel intact: the command composes nothing.
  expect(dispatched).toEqual([
    "two of five files migrated; the enum is the tricky one",
  ])
})

test("each session gets its own board keeper, and asking twice reaches one conversation", async () => {
  const { toolkit, declared } = recordingToolkit()

  await Effect.runPromise(invoke(toolkit, { intent: "started" }, "worker-1"))
  await Effect.runPromise(invoke(toolkit, { intent: "still going" }, "worker-1"))
  await Effect.runPromise(invoke(toolkit, { intent: "started" }, "worker-2"))

  // Three calls, three declarations — and that is fine, because a declaration
  // is idempotent per (sessionId, id). What matters is that the pair differs by
  // session and by nothing else, so two sessions never share a board keeper and
  // one session never accumulates two.
  expect(declared.map(({ sessionId, id }) => `${sessionId}/${id}`)).toEqual([
    "worker-1/board-agent",
    "worker-1/board-agent",
    "worker-2/board-agent",
  ])
})

test("the tool refuses an intent the companion could not use", async () => {
  const { toolkit, dispatched } = recordingToolkit()

  for (const intent of ["", "  padded  ", "x".repeat(4_001)]) {
    const exit = await Effect.runPromiseExit(invoke(toolkit, { intent }))
    expect(Exit.isFailure(exit)).toBe(true)
  }
  // A refused call never reaches the companion, so a bad tool call cannot cost
  // a conversation turn.
  expect(dispatched).toEqual([])
})

test("a companion that cannot answer fails the tool call rather than reporting success", async () => {
  const { toolkit } = recordingToolkit(() =>
    Effect.dieMessage("the companion is unavailable"),
  )

  const exit = await Effect.runPromiseExit(invoke(toolkit, { intent: "done" }))

  expect(Exit.isFailure(exit)).toBe(true)
  if (Exit.isSuccess(exit)) throw new Error("a failed dispatch was reported as queued")
})

test("an author can replace the prompt and the companion's identity without touching the tool", async () => {
  const { toolkit, declared } = recordingToolkit()

  boardAgentFor(toolkit, "worker-9", {
    companionId: "scribe",
    basePrompt: "You keep a very quiet board.",
  })

  expect(declared[0]).toMatchObject({
    id: "scribe",
    sessionId: "worker-9",
    basePrompt: "You keep a very quiet board.",
    capabilities: ["board"],
  })
})

test("the default prompt carries every skill, and dropping one drops it from the prompt", () => {
  const full = boardAgentBasePrompt()
  for (const skill of boardAgentSkills) {
    expect(full).toContain(skill.name)
    expect(full).toContain(skill.guidance)
  }

  const fewer = boardAgentSkills.filter(({ name }) => name !== "ask only when stuck")
  const trimmed = boardAgentBasePrompt(fewer)
  expect(trimmed).not.toContain("ask only when stuck")
  expect(trimmed).toContain("one glance")

  // The prompt is prose an author is meant to rewrite, so this asserts only
  // that the skills reach it — not a single word of the wording around them.
  expect(full.length).toBeGreaterThan(trimmed.length)
})

/* The rest of this file exercises the pattern's parts. This one proves the
   thing the package actually promises: that the directory as shipped is
   something an author can drop into `~/.tend/contexts/` and have work. It
   bundles `tend.context.ts` through the daemon's own builder and loads it, so
   a value imported from `tend` that the context surface does not export — the
   failure decision 8 exists to prevent — shows up here rather than as "context
   build failed" on somebody's canvas. */
test("the shipped context builds and loads the way the daemon loads it", async () => {
  // Built, written, then imported — the daemon's own three steps. The artifact
  // only exists in memory until it is written, which is why the path matters.
  const directory = await mkdtemp(join(tmpdir(), "tend-board-agent-"))
  try {
    const artifact = await buildContextModule(
      join(import.meta.dir, "tend.context.ts"),
    )
    const artifactPath = join(directory, "context.mjs")
    await Bun.write(artifactPath, artifact)
    const loaded = await loadContextModule(artifactPath)
    // The daemon decodes the module's default export through the same schema,
    // so a definition this file could not describe fails here too.
    const definition = await Effect.runPromise(
      decodeContextDefinition(loaded.default),
    )

    expect(definition.id).toBe("board-agent")
    expect(definition.commands?.map((command) => command.id)).toEqual(["board"])
    // Declared, bounded and agent-facing: the description is what a session's
    // agent reads to decide whether this tool is the one it wants.
    const prepared = await Effect.runPromise(
      prepareContextCommands(definition.commands ?? []),
    )
    expect(prepared.descriptors[0]?.description).toContain("do not draw it")
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
