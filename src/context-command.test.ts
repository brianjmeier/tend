import { expect, test } from "bun:test"
import { Effect, Schema } from "effect"
import {
  ContextCommandError,
  defineContextCommand,
  prepareContextCommands,
  type ContextRuntimeToolkit,
} from "./index"
import { decodeContextDefinition, defineContext } from "./context"
import { expectFrozen } from "./test-frozen"

const unusedSessionOperation = () =>
  Effect.dieMessage("session operation is unused")

// Every member dies rather than returning a quiet nothing: a command that
// reaches for one of these in a test that did not mean it to should say so.
const toolkit: ContextRuntimeToolkit = {
  sessions: {
    archive: unusedSessionOperation,
    create: unusedSessionOperation,
    inspect: unusedSessionOperation,
    restore: unusedSessionOperation,
    revive: unusedSessionOperation,
    sendInput: unusedSessionOperation,
    setDisplayName: unusedSessionOperation,
    transfer: unusedSessionOperation,
  },
  companion: () => {
    throw new Error("companion is unused")
  },
}

test("a valid typed context command prepares an agent-safe input descriptor", async () => {
  const command = defineContextCommand({
    id: "start-task",
    description: "Start a session for one task.",
    input: Schema.Struct({ task: Schema.String }),
    output: Schema.Struct({ sessionId: Schema.String }),
    run: ({ input }) =>
      Effect.succeed({ sessionId: `session-${input.task}` }),
  })

  const prepared = await Effect.runPromise(
    prepareContextCommands([command]),
  )

  expect(prepared.descriptors).toEqual([
    {
      id: "start-task",
      description: "Start a session for one task.",
      inputSchema: {
        $schema: "http://json-schema.org/draft-07/schema#",
        type: "object",
        required: ["task"],
        properties: { task: { type: "string" } },
        additionalProperties: false,
      },
    },
  ])
})

/* A command id is the name an agent types to call it, so it has to be usable as
   a tool name. An id with a space in it reaches the agent's tool list as a name
   nothing can call, and the author finds out from a session that quietly cannot
   reach the command. `defineContextCommand` is where the author is standing, so
   that is where the refusal belongs. */
test("an id that cannot be a tool name is refused where the author wrote it", () => {
  const declare = (id: string) => () =>
    defineContextCommand({
      id,
      description: "Run one safe command.",
      input: Schema.Struct({}),
      output: Schema.Null,
      run: () => Effect.succeed(null),
    })

  expect(declare("sync report")).toThrow(/sync report/)
  expect(declare("sync.report")).toThrow()
  expect(declare("-leading-hyphen")).toThrow()
  expect(declare("")).toThrow()
  expect(declare(`x${"y".repeat(64)}`)).toThrow()

  expect(declare("sync_report")().id).toBe("sync_report")
  expect(declare("sync-report")().id).toBe("sync-report")
  expect(declare("_private")().id).toBe("_private")
  expect(declare(`x${"y".repeat(63)}`)().id).toBe(`x${"y".repeat(63)}`)
})

test("command preparation rejects unsafe, duplicate, or excessive declarations with one fixed error", async () => {
  const valid = defineContextCommand({
    id: "safe-command",
    description: "Run one safe command.",
    input: Schema.Struct({}),
    output: Schema.Null,
    run: () => Effect.succeed(null),
  })
  const invalidSets = [
    [{ ...valid, id: "" }],
    [{ ...valid, id: " padded " }],
    [{ ...valid, id: `x${"y".repeat(64)}` }],
    // The daemon holds the same line `defineContextCommand` does, for a
    // declaration that reached it without passing through the constructor.
    [{ ...valid, id: "sync report" }],
    [{ ...valid, id: "sync.report" }],
    [{ ...valid, id: "-leading-hyphen" }],
    [{ ...valid, description: "" }],
    [{ ...valid, description: `x${"y".repeat(256)}` }],
    [valid, { ...valid }],
    Array.from({ length: 33 }, (_, index) => ({
      ...valid,
      id: `command-${index}`,
    })),
  ]

  for (const commands of invalidSets) {
    const result = await Effect.runPromise(
      prepareContextCommands(commands).pipe(Effect.either),
    )
    expect(result._tag).toBe("Left")
    if (result._tag === "Left") {
      expect(result.left).toEqual(
        new ContextCommandError("context-command-invalid"),
      )
    }
  }
})

test("command preparation rejects an output schema that cannot cross the JSON boundary", async () => {
  const command = defineContextCommand({
    id: "unsafe-output",
    description: "Return a runtime-only value.",
    input: Schema.Struct({}),
    output: Schema.DateFromSelf,
    run: () => Effect.succeed(new Date(0)),
  })

  const result = await Effect.runPromise(
    prepareContextCommands([command]).pipe(Effect.either),
  )

  expect(result._tag).toBe("Left")
  if (result._tag === "Left") {
    expect(result.left).toEqual(
      new ContextCommandError("context-command-invalid"),
    )
  }
})

test("a prepared command strictly decodes input, receives exact caller attribution, and encodes output", async () => {
  const calls: unknown[] = []
  const command = defineContextCommand({
    id: "count-task",
    description: "Count one task.",
    input: Schema.Struct({
      task: Schema.String,
      count: Schema.NumberFromString,
    }),
    output: Schema.NumberFromString,
    run: (invocation) =>
      Effect.sync(() => {
        calls.push(invocation)
        return invocation.input.count + 1
      }),
  })
  const prepared = await Effect.runPromise(
    prepareContextCommands([command]),
  )

  const result = await Effect.runPromise(
    prepared.invoke({
      commandId: "count-task",
      input: { task: "login", count: "2" },
      caller: {
        sessionId: "session-1",
        currentContextId: "workers",
      },
      invocationId: "invocation-1",
      toolkit,
    }),
  )

  expect(result).toBe("3")
  expect(calls).toEqual([
    {
      input: { task: "login", count: 2 },
      caller: {
        sessionId: "session-1",
        currentContextId: "workers",
      },
      invocationId: "invocation-1",
      toolkit,
    },
  ])
})

test("prepared commands snapshot validated behavior and immutable descriptors", async () => {
  const command = defineContextCommand({
    id: "stable-command",
    description: "Keep the staged command stable.",
    input: Schema.Struct({ value: Schema.String }),
    output: Schema.String,
    run: ({ input }) => Effect.succeed(input.value),
  })
  const prepared = await Effect.runPromise(
    prepareContextCommands([command]),
  )

  Object.assign(command, {
    input: Schema.Struct({ changed: Schema.Boolean }),
    run: () => Effect.succeed("mutated"),
  })

  const result = await Effect.runPromise(
    prepared.invoke({
      commandId: "stable-command",
      input: { value: "original" },
      caller: {
        sessionId: "session-1",
        currentContextId: "workers",
      },
      invocationId: "invocation-stable",
      toolkit,
    }),
  )

  expect(result).toBe("original")
  expect(Object.isFrozen(prepared.descriptors)).toBe(true)
  expectFrozen(prepared.descriptors[0])
})

test("invocation rejects a schema-valid but non-JSON output with fixed safe copy", async () => {
  const command = defineContextCommand({
    id: "unsafe-json",
    description: "Attempt to return an unsafe JSON value.",
    input: Schema.Struct({}),
    output: Schema.Unknown,
    run: () => Effect.succeed({ value: undefined }),
  })
  const prepared = await Effect.runPromise(
    prepareContextCommands([command]),
  )

  const result = await Effect.runPromise(
    prepared
      .invoke({
        commandId: "unsafe-json",
        input: {},
        caller: {
          sessionId: "session-1",
          currentContextId: "workers",
        },
        invocationId: "invocation-2",
        toolkit,
      })
      .pipe(Effect.either),
  )

  expect(result._tag).toBe("Left")
  if (result._tag === "Left") {
    expect(result.left).toEqual(
      new ContextCommandError("context-command-output-invalid"),
    )
  }
})

test("command metadata and encoded results have fixed byte bounds", async () => {
  const oversizedMetadata = defineContextCommand({
    id: "oversized-metadata",
    description: "Declare an input with oversized metadata.",
    input: Schema.Struct({
      value: Schema.String.annotations({ description: "x".repeat(70_000) }),
    }),
    output: Schema.Null,
    run: () => Effect.succeed(null),
  })

  const metadataResult = await Effect.runPromise(
    prepareContextCommands([oversizedMetadata]).pipe(Effect.either),
  )

  expect(metadataResult._tag).toBe("Left")
  if (metadataResult._tag === "Left") {
    expect(metadataResult.left).toEqual(
      new ContextCommandError("context-command-invalid"),
    )
  }

  const oversizedResult = defineContextCommand({
    id: "oversized-result",
    description: "Return an oversized encoded result.",
    input: Schema.Struct({}),
    output: Schema.String,
    run: () => Effect.succeed("x".repeat(70_000)),
  })
  const prepared = await Effect.runPromise(
    prepareContextCommands([oversizedResult]),
  )
  const result = await Effect.runPromise(
    prepared
      .invoke({
        commandId: "oversized-result",
        input: {},
        caller: {
          sessionId: "session-1",
          currentContextId: "workers",
        },
        invocationId: "invocation-3",
        toolkit,
      })
      .pipe(Effect.either),
  )

  expect(result._tag).toBe("Left")
  if (result._tag === "Left") {
    expect(result.left).toEqual(
      new ContextCommandError("context-command-output-invalid"),
    )
  }
})

test("a context definition can own prepared static commands", async () => {
  const command = defineContextCommand({
    id: "archive-current-session",
    description: "Archive the calling session.",
    input: Schema.Struct({}),
    output: Schema.Null,
    run: () => Effect.succeed(null),
  })
  const definition = defineContext({
    id: "babysit-prs",
    title: "Babysit PRs",
    commands: [command],
  })

  const decoded = await Effect.runPromise(decodeContextDefinition(definition))

  expect(decoded.commands).toEqual([command])
})

test("output inspection failures stay inside the fixed safe error boundary", async () => {
  const unsafeOutput = Object.defineProperty({}, "secret", {
    enumerable: true,
    get: () => {
      throw new Error("private getter failure")
    },
  })
  const command = defineContextCommand({
    id: "throwing-output",
    description: "Attempt to return a throwing object.",
    input: Schema.Struct({}),
    output: Schema.Unknown,
    run: () => Effect.succeed(unsafeOutput),
  })
  const prepared = await Effect.runPromise(prepareContextCommands([command]))

  const result = await Effect.runPromise(
    prepared
      .invoke({
        commandId: "throwing-output",
        input: {},
        caller: {
          sessionId: "session-1",
          currentContextId: "workers",
        },
        invocationId: "invocation-4",
        toolkit,
      })
      .pipe(Effect.either),
  )

  expect(result._tag).toBe("Left")
  if (result._tag === "Left") {
    expect(result.left).toEqual(
      new ContextCommandError("context-command-output-invalid"),
    )
  }
})
