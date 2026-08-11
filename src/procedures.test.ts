import { describe, expect, test } from "bun:test"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { digestEncodedContextTransferFiles } from "./context-transfer"
import { buildProcedures, makeCommandProcedureResolver } from "./procedures"
import { createSessionHost } from "./session-host"
import type { ContextRecord } from "./state-document"
import { openStateWriter } from "./state-writer"
import { fakeTerminalSpawn } from "./test-terminal"
import { TEND_TOOL_DEFINITIONS, type Terminal } from "./tend/index"

const bareContext = (id: string): ContextRecord => ({
  id,
  title: id,
  updatedRevision: 0,
  draw: null,
  view: null,
  pendingVersion: null,
  conditions: [],
  sessions: [],
})

const quietTerminal: Terminal = {
  id: "fake",
  spawn: () => fakeTerminalSpawn("t-1"),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}

const openWorld = async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-procedures-"))
  const writer = await openStateWriter({ stateDirectory: directory })
  await writer.write((document) => ({
    ...document,
    contexts: [bareContext("workers")],
  }))
  const sessions = createSessionHost({ writer, socketPath: "/tmp/x.sock" })
  sessions.registerAdapter("workers", quietTerminal)
  const reloads: Array<{
    contextId: string
    expectedFingerprint: string
    retainedInvocationId?: string
  }> = []
  const hosted: Array<{ name: string; input: unknown }> = []
  return {
    writer,
    reloads,
    hosted,
    procedures: buildProcedures({
      sessions,
      drawContext: async (contextId, view) => {
        await writer.write((document) => ({
          ...document,
          contexts: document.contexts.map((context) =>
            context.id === contextId ? { ...context, draw: view } : context,
          ),
        }))
      },
      commandTools: () => [],
      reloadContext: async (
        contextId: string,
        expectedFingerprint: string,
        retainedInvocationId?: string,
      ) => {
        reloads.push({ contextId, expectedFingerprint, retainedInvocationId })
        return { fingerprint: "ready-workers", revision: 7 }
      },
      remoteHosting: {
        ready: async () => {},
        stop: async () => {},
        sync: async (input) => {
          hosted.push({ name: "host.sync", input })
          return {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            activeFingerprint: null,
          }
        },
        activate: async (input) => {
          hosted.push({ name: "host.activate", input })
          return {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            revision: 8,
          }
        },
      },
    }),
  }
}

describe("the hosted command procedure namespace", () => {
  test("one resolver owns the three-segment grammar and agent token forwarding", async () => {
    const calls: unknown[][] = []
    const resolve = makeCommandProcedureResolver(
      async (contextId, commandName, input, agentToken) => {
        calls.push([contextId, commandName, input, agentToken])
        return "ran"
      },
    )

    for (const name of [
      "commands",
      "commands.workers",
      "commands.workers.run.extra",
      "command.workers.run",
    ]) {
      expect(resolve(name)).toBeUndefined()
    }

    const procedure = resolve("commands.workers.run")
    expect(procedure).toBeDefined()
    expect(
      await procedure?.(
        { value: 3 },
        {
          caller: {
            kind: "agent",
            sessionId: "sess-1",
            contextId: "workers",
            token: "0123456789abcdef0123456789abcdef",
          },
        },
      ),
    ).toBe("ran")
    expect(calls).toEqual([
      [
        "workers",
        "run",
        { value: 3 },
        "0123456789abcdef0123456789abcdef",
      ],
    ])
  })
})

describe("the user's session procedures", () => {
  test("all nine advertised definitions own one implementation arm", async () => {
    const { writer, procedures } = await openWorld()
    expect(Object.getPrototypeOf(procedures)).toBeNull()
    expect(
      TEND_TOOL_DEFINITIONS.map(({ name }) => [
        name,
        Object.hasOwn(procedures, name),
        typeof procedures[name],
      ]),
    ).toEqual(
      TEND_TOOL_DEFINITIONS.map(({ name }) => [name, true, "function"]),
    )
    for (const inherited of ["__proto__", "constructor", "toString"]) {
      expect(Object.hasOwn(procedures, inherited)).toBe(false)
    }
    await writer.close()
  })

  test("spawn, kill, revive round-trip through the table", async () => {
    const { writer, procedures } = await openWorld()
    const spawned = (await procedures["sessions.spawn"]({
      contextId: "workers",
      displayName: "From the app",
      launch: { executable: "sh" },
    })) as { id: string }
    expect(writer.current().contexts[0].sessions[0].id).toBe(spawned.id)
    await procedures["sessions.kill"]({ id: spawned.id })
    expect(writer.current().contexts[0].sessions).toEqual([])
    await writer.close()
  })

  test("unknown keys and missing targets are refused speakably", async () => {
    const { writer, procedures } = await openWorld()
    await expect(
      procedures["sessions.spawn"]({
        contextId: "workers",
        displayName: "X",
        launch: { executable: "sh" },
        surprise: 1,
      }),
    ).rejects.toThrow(/surprise/)
    await expect(procedures["sessions.kill"]({})).rejects.toThrow(/id/)
    await expect(
      procedures["sessions.revive"]({ id: "sess-nope" }),
    ).rejects.toThrow(/sess-nope/)
    await writer.close()
  })

  test("sessions.spawn refuses an env array advertised as an object", async () => {
    const { writer, procedures } = await openWorld()

    await expect(
      procedures["sessions.spawn"]({
        contextId: "workers",
        displayName: "Array env",
        launch: { executable: "sh", env: ["array-value"] },
      }),
    ).rejects.toThrow(/env/)
    expect(writer.current().contexts[0]!.sessions).toEqual([])
    await writer.close()
  })

  test.each([
    ["empty display name", { displayName: "", launch: { executable: "sh" } }, /display name/i],
    ["padded display name", { displayName: " padded", launch: { executable: "sh" } }, /display name/i],
    ["multi-line display name", { displayName: "two\nlines", launch: { executable: "sh" } }, /display name/i],
    ["long display name", { displayName: "x".repeat(81), launch: { executable: "sh" } }, /display name/i],
    ["empty executable", { displayName: "Fine", launch: { executable: "" } }, /executable/i],
    ["array launch", { displayName: "Fine", launch: [] }, /launch/i],
    ["record args", { displayName: "Fine", launch: { executable: "sh", args: {} } }, /args/i],
    ["non-string arg", { displayName: "Fine", launch: { executable: "sh", args: [1] } }, /args/i],
    ["non-string cwd", { displayName: "Fine", launch: { executable: "sh", cwd: 1 } }, /cwd/i],
    ["non-string env value", { displayName: "Fine", launch: { executable: "sh", env: { BAD: 1 } } }, /env/i],
    ["unknown launch key", { displayName: "Fine", launch: { executable: "sh", surprise: true } }, /surprise/i],
  ] as const)("sessions.spawn rejects %s from its advertised schema", async (_label, spawn, message) => {
    const { writer, procedures } = await openWorld()
    await expect(
      procedures["sessions.spawn"]({ contextId: "workers", ...spawn }),
    ).rejects.toThrow(message)
    expect(writer.current().contexts[0]!.sessions).toEqual([])
    await writer.close()
  })

  test("sessions.spawn keeps prototype-named env keys as inert string data", async () => {
    const { writer, procedures } = await openWorld()
    const env = JSON.parse(
      '{"__proto__":"proto","constructor":"ctor","toString":"string"}',
    )
    await procedures["sessions.spawn"]({
      contextId: "workers",
      displayName: "Prototype env",
      launch: { executable: "sh", env },
    })

    const stored = writer.current().contexts[0]!.sessions[0]!.launch.env!
    expect(Object.keys(stored)).toEqual(["__proto__", "constructor", "toString"])
    expect(Object.getPrototypeOf(stored)).toBeNull()
    expect({}.constructor).toBe(Object)
    await writer.close()
  })

  test.each([
    [{ displayName: "Fine", launch: [] }, "spawn needs its launch: { executable, args?, cwd?, env? }."],
    [{ displayName: "Fine", launch: { executable: "sh", args: {} } }, "The launch args must be an array of strings."],
    [{ displayName: "Fine", launch: { executable: "sh", args: [1] } }, "The launch args must be an array of strings."],
    [{ displayName: "Fine", launch: { executable: "sh", cwd: 1 } }, "The launch cwd must be a string."],
    [{ displayName: "Fine", launch: { executable: "sh", env: [] } }, "The launch env must be an object of strings."],
    [{ displayName: "Fine", launch: { executable: "sh", env: { BAD: 1 } } }, 'The launch env value for "BAD" must be a string.'],
    [{ displayName: "Fine", launch: { executable: "sh", surprise: true } }, 'The launch does not know the key "surprise".'],
  ] as const)("sessions.spawn preserves its established nested refusal copy %#", async (spawn, message) => {
    const { writer, procedures } = await openWorld()
    await expect(
      procedures["sessions.spawn"]({ contextId: "workers", ...spawn }),
    ).rejects.toThrow(message)
    await writer.close()
  })

  test("card is an explicit draw choice: omission refuses and null clears", async () => {
    const { writer, procedures } = await openWorld()
    const spawned = (await procedures["sessions.spawn"]({
      contextId: "workers",
      displayName: "Card",
      launch: { executable: "sh" },
    })) as { id: string }

    await expect(
      procedures["sessions.draw"]({ id: spawned.id }),
    ).rejects.toThrow(/card/)
    await expect(
      procedures["sessions.draw"]({ id: spawned.id, card: null }),
    ).resolves.toBeUndefined()
    expect(writer.current().contexts[0].sessions[0].card.context).toBeNull()
    await writer.close()
  })
})

describe("the hosting procedures", () => {
  test("host.reload carries one strict contextId and expected fingerprint to the host", async () => {
    const { writer, procedures, reloads } = await openWorld()
    expect(
      await procedures["host.reload"]({
        contextId: "workers",
        expectedFingerprint: "ready-workers",
      }),
    ).toEqual({ fingerprint: "ready-workers", revision: 7 })
    expect(reloads).toEqual([
      {
        contextId: "workers",
        expectedFingerprint: "ready-workers",
        retainedInvocationId: undefined,
      },
    ])
    expect(
      await procedures["host.reload"](
        {
          contextId: "workers",
          expectedFingerprint: "ready-workers",
        },
        { retainedInvocationId: "retained-reload" },
      ),
    ).toEqual({ fingerprint: "ready-workers", revision: 7 })
    expect(reloads[1]).toEqual({
      contextId: "workers",
      expectedFingerprint: "ready-workers",
      retainedInvocationId: "retained-reload",
    })
    await expect(
      procedures["host.reload"]({
        contextId: "workers",
        expectedFingerprint: "ready-workers",
        all: true,
      }),
    ).rejects.toThrow(/all/)
    await expect(
      procedures["host.reload"]({ contextId: "workers" }),
    ).rejects.toThrow(/expectedFingerprint/)
    await writer.close()
  })

  test("host.sync and host.activate strictly carry machine identity and exact bytes", async () => {
    const { writer, procedures, hosted } = await openWorld()
    const files = [
      {
        path: "tend.context.ts",
        contents: Buffer.from("source").toString("base64"),
      },
    ]
    const transferDigest = digestEncodedContextTransferFiles(files)
    const removedTransferDigest = digestEncodedContextTransferFiles([])
    expect(
      await procedures["host.sync"]({
        machineId: "brian@dev.internal",
        contextId: "workers",
        fingerprint: "fp-1",
        transferDigest,
        files,
      }),
    ).toEqual({
      fingerprint: "fp-1",
      transferDigest,
      activeFingerprint: null,
    })
    expect(
      await procedures["host.activate"]({
        machineId: "brian@dev.internal",
        contextId: "workers",
        fingerprint: "fp-1",
        transferDigest,
      }),
    ).toEqual({ fingerprint: "fp-1", transferDigest, revision: 8 })
    expect(
      await procedures["host.sync"]({
        machineId: "brian@dev.internal",
        contextId: "workers",
        fingerprint: "removed-fp-1",
        transferDigest: removedTransferDigest,
        removed: true,
      }),
    ).toEqual({
      fingerprint: "removed-fp-1",
      transferDigest: removedTransferDigest,
      activeFingerprint: null,
    })
    expect(hosted).toEqual([
      {
        name: "host.sync",
        input: {
          machineId: "brian@dev.internal",
          contextId: "workers",
          fingerprint: "fp-1",
          transferDigest,
          files,
        },
      },
      {
        name: "host.activate",
        input: {
          machineId: "brian@dev.internal",
          contextId: "workers",
          fingerprint: "fp-1",
          transferDigest,
        },
      },
      {
        name: "host.sync",
        input: {
          machineId: "brian@dev.internal",
          contextId: "workers",
          fingerprint: "removed-fp-1",
          transferDigest: removedTransferDigest,
          removed: true,
        },
      },
    ])

    await expect(
      procedures["host.sync"]({
        machineId: "brian@dev.internal",
        contextId: "workers",
        fingerprint: "fp-1",
        transferDigest,
        files: [{ path: "tend.context.ts", contents: "c291cmNl", mode: 0o777 }],
      }),
    ).rejects.toThrow(/mode/)
    await expect(
      procedures["host.activate"]({
        machineId: "brian@dev.internal",
        contextId: "workers",
        fingerprint: "fp-1",
        transferDigest,
        newest: true,
      }),
    ).rejects.toThrow(/newest/)
    await writer.close()
  })
})
