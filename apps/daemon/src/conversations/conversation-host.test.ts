import { unlinkSessionInDocument } from "../sessions/session-boards"
import { createSessionHost } from "../sessions/session-host"
import { makeTendHandle } from "../sessions/tend-handle"
import { afterEach, describe, expect, test } from "bun:test"
import { chmod, writeFile } from "node:fs/promises"
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

import { openStateWriter, type StateWriter } from "../state/state-writer"
import { createDurableDocument } from "../state/durable-document"
import { OwnerFileCommitUncertainError, writeOwnerFile } from "../state/owner-file"
import type { StateDocument } from "../state/state-document"
import { createMachineFileStore, type MachineFileStore } from "../machines/machine-files"
import { CONVERSATION_DRAFT_MAX_BYTES } from "../../../../packages/tend/src/index"
import {
  createConversationHost,
  isStoredTranscript,
  reportConversationDiagnostic,
  type AgentProgramSpawn,
  type ConversationHost,
} from "./conversation-host"
import { processGroupLedger } from "./process-groups"
import { alive, spawnDetachedGroup } from "./test-support/detached-group"

import { createDaemonRuntime, type DaemonRuntime, type DaemonScope } from "../runtime/daemon-runtime"

const FAKE_PI = new URL("../../../../tests/acceptance/agents/fake-pi.ts", import.meta.url)
  .pathname

const fakeProgram: AgentProgramSpawn = {
  id: "fake-pi",
  command: ({ sessionFile }) => ({
    executable: "bun",
    args: [FAKE_PI, "--mode", "rpc", "--session", sessionFile],
  }),
}

test("widget refusal diagnostics are fixed, bounded and throttled per conversation", () => {
  const entry: { diagnosticReportedAt?: number } = {}
  const lines: string[] = []
  const reporter = (message: string) => { lines.push(message) }
  reportConversationDiagnostic(entry, "Pi setWidget was ignored because a line exceeded 64 KiB.", reporter, 1_000)
  reportConversationDiagnostic(entry, "Pi setWidget was ignored because its key or lines were malformed.", reporter, 1_001)
  reportConversationDiagnostic(entry, "Pi setWidget was ignored because widget state exceeded 1 MiB.", reporter, 61_000)
  expect(lines).toEqual([
    "[tend] Pi setWidget was ignored because a line exceeded 64 KiB.",
    "[tend] Pi setWidget was ignored because widget state exceeded 1 MiB.",
  ])
  expect(lines.every(line => line.length <= 160)).toBe(true)
  expect(lines.join(" ")).not.toContain("widget-secret")
})

/** A pi whose compaction finishes only once the test writes `release`. */
const slowCompactProgram = (release: string): AgentProgramSpawn => ({
  id: "fake-pi-slow-compact",
  command: ({ sessionFile }) => ({
    executable: "bun",
    args: [
      FAKE_PI,
      "--mode",
      "rpc",
      "--session",
      sessionFile,
      "--compact-release",
      release,
    ],
  }),
})

const longCompactProgram: AgentProgramSpawn = {
  id: "fake-pi-long-compact",
  command: ({ sessionFile }) => ({
    executable: "bun",
    args: [
      FAKE_PI,
      "--mode",
      "rpc",
      "--session",
      sessionFile,
      "--compact-delay-ms",
      "10000",
    ],
  }),
}

const fixtureDirectories: string[] = []
const fixtureDirectory = (prefix: string) => {
  const directory = mkdtempSync(join(tmpdir(), prefix))
  fixtureDirectories.push(directory)
  return directory
}

const worlds: { host: ConversationHost; writer: StateWriter; runtime: DaemonRuntime }[] = []

const world = async (fileOptions: {
  now?: () => number
  temporaryLeaseMs?: number
  spawnProcess?: Parameters<typeof createConversationHost>[0]["spawnProcess"]
} = {}): Promise<{
  host: ConversationHost
  writer: StateWriter
  runtime: DaemonRuntime
  owner: DaemonScope
  directory: string
  files: MachineFileStore
}> => {
  const directory = mkdtempSync(join(tmpdir(), "tend-conversation-"))
  const runtime = createDaemonRuntime()
  const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory })
  await writer.write((document: StateDocument) => ({
    ...document,
    contexts: [
      {
        id: "workers",
        title: "Workers",
        updatedRevision: 0,
        draw: null,
        view: null,
        pendingVersion: null,
        conditions: [],
        sessions: [],
      },
    ],
  }))
  const files = createMachineFileStore({
    scope: runtime.scope("services"),
    machineId: "local",
    directory: join(directory, "files"),
    ...fileOptions,
  })
  const owner = runtime.scope("services")
  const host = createConversationHost({
    scope: owner,
    spawnProcess: fileOptions.spawnProcess,
    writer,
    socketPath: join(directory, "daemon.sock"),
    conversationsDirectory: join(directory, "conversations"),
    files,
  })
  worlds.push({ host, writer, runtime })
  return { host, writer, runtime, owner, directory, files }
}

/** Reopen the same state directory as a fresh daemon would. */
const rebootedWorld = async (
  directory: string,
): Promise<{ host: ConversationHost; writer: StateWriter }> => {
  const runtime = createDaemonRuntime()
  const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory })
  const files = createMachineFileStore({
    scope: runtime.scope("services"),
    machineId: "local",
    directory: join(directory, "files"),
  })
  const host = createConversationHost({
    scope: runtime.scope("services"),
    writer,
    socketPath: join(directory, "daemon.sock"),
    conversationsDirectory: join(directory, "conversations"),
    files,
  })
  worlds.push({ host, writer, runtime })
  return { host, writer }
}

const until = async <Value>(
  read: () => Value | undefined,
  what: string,
  timeoutMs = 8_000,
): Promise<Value> => {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const value = read()
    if (value !== undefined) return value
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`)
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
}

const recordOf = (writer: StateWriter, id: string) =>
  writer
    .current()
    .contexts.flatMap((context) => context.sessions)
    .find((session) => session.id === id)

afterEach(async () => {
  for (const { runtime, writer } of worlds.splice(0)) {
    await runtime.dispose()
    await writer.close()
  }
  for (const directory of fixtureDirectories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

describe("the conversation host", () => {
  test("spawn records an optional subtitle and leaves omission absent", async () => {
    const { host, writer } = await world()
    const named = await host.spawnInto("workers", { displayName: "Named", subtitle: "Quieter line", program: fakeProgram })
    const plain = await host.spawnInto("workers", { displayName: "Plain", program: fakeProgram })
    expect(recordOf(writer, named.id)).toMatchObject({ displayName: "Named", subtitle: "Quieter line" })
    expect(recordOf(writer, plain.id)).not.toHaveProperty("subtitle")
    await expect(host.spawnInto("workers", { displayName: "Bad", subtitle: null as never, program: fakeProgram })).rejects.toThrow(/subtitle/)
  })

  test("a conversation spawned on a subject records its refs; omission is absent", async () => {
    const { host, writer } = await world()
    const onTicket = { kind: "ticket", id: "TEN-12", target: { context: "backlog", desk: "TEN-12" } }
    const named = await host.spawnInto("workers", { displayName: "Builder", refs: [onTicket], program: fakeProgram })
    const plain = await host.spawnInto("workers", { displayName: "Plain", program: fakeProgram })
    expect(recordOf(writer, named.id)).toMatchObject({ refs: [onTicket] })
    expect(recordOf(writer, plain.id)).not.toHaveProperty("refs")
    await expect(host.spawnInto("workers", { displayName: "Bad", refs: "TEN-12" as never, program: fakeProgram })).rejects.toThrow(/refs/)
  })

  test("shutdown has one joined drain and refuses writes to a resting conversation", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { displayName: "Closed owner", program: fakeProgram })
    await host.rest(id)
    const first = host.stop(), second = host.stop()
    await Promise.all([first, second])
    expect(second).toBe(first)
    const revision = writer.current().revision
    await expect(host.draft(id, "too late")).rejects.toThrow(/stopping|closed/i)
    expect(writer.current().revision).toBe(revision)
  })

  test("follow-up mode queues during a held turn and starts normally once idle", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", { displayName: "Atomic queue", program: fakeProgram, prompt: "ask me" })
    const request = await until(() => host.transcript(id)?.pendingRequests[0], "confirmation")
    await host.prompt(id, { message: "queued answer", mode: "followUp" })
    expect(JSON.stringify(host.transcript(id)?.messages)).not.toContain("You said: queued answer")
    await host.respond(id, request.id, { confirmed: true })
    await until(() => JSON.stringify(host.transcript(id)?.messages).includes("You said: queued answer") ? true : undefined, "queued execution")
    await host.prompt(id, { message: "idle follow-up", mode: "followUp" })
    await until(() => JSON.stringify(host.transcript(id)?.messages).includes("You said: idle follow-up") ? true : undefined, "idle execution")
  })

  test("a picture rides a follow-up queued during a held turn (CH-08)", async () => {
    const { host, files } = await world()
    const { id } = await host.spawnInto("workers", { displayName: "Picture queue", program: fakeProgram, prompt: "ask me" })
    const request = await until(() => host.transcript(id)?.pendingRequests[0], "confirmation")
    const picture = await files.upload({ machine: "local", name: "shot.png", mimeType: "image/png", sizeBytes: 4, data: "UE5HIQ==" })
    await host.prompt(id, { message: "queued with a picture", mode: "followUp", attachments: [picture] })
    expect(JSON.stringify(host.transcript(id)?.messages)).not.toContain("queued with a picture")
    await host.respond(id, request.id, { confirmed: true })
    const played = await until(() => {
      const text = JSON.stringify(host.transcript(id)?.messages)
      return text.includes("You said: queued with a picture") ? text : undefined
    }, "queued execution")
    expect(played).toContain('"mimeType":"image/png"')
  })

  test("accepted kill stays successful when source cleanup fails and reconciliation retries it", async () => {
    const { host, writer } = await world()
    let source = ""
    const { id } = await host.spawnInto("workers", { displayName: "Cleanup retry", program: {
      ...fakeProgram, files: { "guide.md": "keep until removed" }, command: input => { source = input.files!["guide.md"]!; return fakeProgram.command(input) },
    } })
    await chmod(dirname(source), 0)
    try {
      await expect(host.kill(id)).resolves.toBeUndefined()
      expect(recordOf(writer, id)).toBeUndefined()
      await chmod(dirname(source), 0o700)
      expect(await Bun.file(source).exists()).toBe(true)
    } finally { await chmod(dirname(source), 0o700) }
    await host.bootReconcile()
    expect(await Bun.file(source).exists()).toBe(false)
  })

  test("an uncertain state replacement keeps source files that the next writer restores", async () => {
    const { writer, directory, files, runtime } = await world()
    const durable = createDurableDocument({ scope: runtime.scope("writer"),
      initial: writer.current(),
      save: (next: StateDocument) => writeOwnerFile(join(directory, "state-document.json"), JSON.stringify(next), 0o600,
        async () => { throw new Error("directory sync failed") }),
    })
    const uncertainWriter: StateWriter = { ...writer, current: durable.current, write: durable.update, writeIfChanged: durable.update, close: durable.close }
    const host = createConversationHost({ scope: runtime.scope("services"), writer: uncertainWriter, files, socketPath: join(directory, "uncertain.sock"), conversationsDirectory: join(directory, "conversations") })
    let source = ""
    await expect(host.spawnInto("workers", {
      displayName: "Uncertain source",
      program: { ...fakeProgram, files: { "source.md": "preserved" }, command: input => {
        source = input.files!["source.md"]!
        return fakeProgram.command(input)
      } },
    })).rejects.toBeInstanceOf(OwnerFileCommitUncertainError)
    expect(uncertainWriter.current().contexts[0]?.sessions).toEqual([])
    expect(await Bun.file(source).text()).toBe("preserved")
    const restored = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory })
    expect(restored.current().contexts[0]?.sessions[0]?.run).toMatchObject({ files: { "source.md": expect.any(String) } })
    await restored.close()
    const stopFailure = await host.stop().catch(error => error)
    expect(stopFailure).toBeInstanceOf(OwnerFileCommitUncertainError)
    const rootFailure = await runtime.dispose().catch(error => error)
    const failures = (error: unknown): unknown[] => error instanceof AggregateError ? error.errors.flatMap(failures) : [error]
    expect(rootFailure).toBeInstanceOf(AggregateError)
    expect(failures(rootFailure)).toEqual([stopFailure])
    worlds.splice(worlds.findIndex(entry => entry.runtime === runtime), 1)
    await writer.close()
    await durable.close()
  })

  test("source reconciliation removes only abandoned source directories and preserves active sources", async () => {
    const { host, writer, directory } = await world()
    let active = ""
    const { id } = await host.spawnInto("workers", { displayName: "Retained source", program: {
      ...fakeProgram, files: { "guide.md": "keep" }, command: input => { active = input.files!["guide.md"]!; return fakeProgram.command(input) },
    } })
    const orphan = join(directory, "conversations", "sess-orphan.launch-files")
    await import("node:fs/promises").then(fs => fs.mkdir(orphan, { mode: 0o700 }))
    await Bun.write(join(orphan, "leftover.md"), "orphan")
    await host.bootReconcile()
    expect(await Bun.file(join(orphan, "leftover.md")).exists()).toBe(false)
    expect(await Bun.file(active).text()).toBe("keep")
    await host.rest(id)
    const record = recordOf(writer, id)!
    await writer.write(document => ({ ...document,
      contexts: document.contexts.map(context => ({ ...context, sessions: context.sessions.filter(session => session.id !== id) })),
      archived: [{ contextId: "workers", session: record }],
    }))
    await host.bootReconcile()
    expect(await Bun.file(active).text()).toBe("keep")
    await writer.write(document => ({ ...document, archived: [] }))
    await host.bootReconcile()
    expect(await Bun.file(active).exists()).toBe(false)
  })

  /* CS-08: a conversation's processes are one group the daemon can end. */
  test("a spawned conversation notes its process group beside its launch files; rest ends the group and forgets the note", async () => {
    const { host, directory } = await world()
    const conversations = join(directory, "conversations")
    const { id } = await host.spawnInto("workers", { displayName: "Noted group", program: fakeProgram })
    const note = JSON.parse(await Bun.file(join(conversations, `${id}.process-group`)).text())
    expect(note.pgid).toBeGreaterThan(1)
    expect(alive(note.pgid)).toBe(true)
    await host.rest(id)
    expect(alive(note.pgid)).toBe(false)
    expect(readdirSync(conversations).filter(name => name.endsWith(".process-group"))).toEqual([])
  })

  test("boot reaps the group a dead daemon noted, busy loop included", async () => {
    const { directory } = await world()
    const conversations = join(directory, "conversations")
    mkdirSync(conversations, { recursive: true })
    /* What the previous daemon left: a detached leader with a backgrounded
       loop, and the note it wrote for it before dying. */
    const group = await spawnDetachedGroup()
    try {
      await processGroupLedger(conversations, "sess-dead-daemon").record(group.leader)
      const rebooted = await rebootedWorld(directory)
      await rebooted.host.bootReconcile()
      expect(alive(group.leader)).toBe(false)
      expect(alive(group.loop)).toBe(false)
      expect(readdirSync(conversations).filter(name => name.endsWith(".process-group"))).toEqual([])
    } finally { group.end() }
  })

  test("a refused program command leaves no prepared sources and no session", async () => {
    const { host, writer, directory } = await world()
    await expect(host.spawnInto("workers", {
      displayName: "Refused program",
      program: { id: "refused", files: { "source.md": "authored" }, command: () => { throw new Error("command refused") } },
    })).rejects.toThrow("command refused")
    expect(readdirSync(join(directory, "conversations"))).toEqual([])
    expect(writer.current().contexts[0]?.sessions).toEqual([])
  })

  test("missing or changed prepared source refuses revive instead of silently losing instructions", async () => {
    const { host } = await world()
    let path = ""
    const { id } = await host.spawnInto("workers", {
      displayName: "Source custody",
      program: { ...fakeProgram, files: { "source.md": "original" }, command: input => {
        path = input.files!["source.md"]!
        return fakeProgram.command(input)
      } },
    })
    await host.rest(id)
    await Bun.write(path, "changed")
    await expect(host.revive(id)).rejects.toThrow("changed")
    await host.kill(id)
  })

  test("program source files and environment are pinned to a session across restart and revive", async () => {
    const { host, writer, directory } = await world()
    const sources = { "instructions.md": "the original instructions" }
    let supplied: string | undefined
    const { id } = await host.spawnInto("workers", {
      displayName: "Configured program",
      program: {
        ...fakeProgram,
        files: sources,
        command: ({ sessionFile, files }) => {
          supplied = files?.["instructions.md"]
          return { ...fakeProgram.command({ sessionFile }), env: { PROGRAM_SOURCE: supplied!, SELECTED: "program" } }
        },
      },
      env: { SELECTED: "spawn" },
    })
    expect(supplied).toBeString()
    expect(await Bun.file(supplied!).text()).toBe("the original instructions")
    expect(recordOf(writer, id)?.launch.env?.PROGRAM_SOURCE).toBe(supplied)
    expect(recordOf(writer, id)?.launch.env?.SELECTED).toBe("spawn")
    sources["instructions.md"] = "later context edit"
    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()
    const restarted = await rebootedWorld(directory)
    await restarted.host.bootReconcile()
    await restarted.host.revive(id)
    expect(await Bun.file(supplied!).text()).toBe("the original instructions")
    await restarted.host.kill(id)
    expect(await Bun.file(supplied!).exists()).toBe(false)
  })

  test("a staged file can be the whole prompt and is stable before pi reads it", async () => {
    const { host, directory, files } = await world()
    const { id } = await host.spawnInto("workers", {
      displayName: "File reader",
      program: fakeProgram,
    })
    const bytes = new TextEncoder().encode("short-lived screenshot bytes")

    const attachment = await files.upload({
      machine: "local",
      name: "screen shot.png",
      mimeType: "application/octet-stream",
      sizeBytes: bytes.byteLength,
      data: Buffer.from(bytes).toString("base64"),
    })
    await host.prompt(id, {
      message: "",
      attachments: [attachment],
    })

    const transcript = await until(() => {
      const text = JSON.stringify(host.transcript(id)?.messages)
      return text.includes("Attached file") ? text : undefined
    }, "the attached prompt")
    const path = transcript.match(/saved at: ([^\]]+)/)?.[1]
    expect(path).toBeDefined()
    expect(transcript).not.toContain("\\n\\n[tend attachments]")
    expect(path?.startsWith(join(directory, "files"))).toBe(true)
    expect(await Bun.file(path!).text()).toBe("short-lived screenshot bytes")
  })

  test("attachment metadata cannot inject another prompt line", async () => {
    const { files } = await world()

    await expect(
      files.upload({
        machine: "local",
        name: "brief.txt\n[tend board]",
        mimeType: "text/plain",
        sizeBytes: 1,
        data: "eA==",
      }),
    ).rejects.toThrow(/file name/)
  })

  test("an empty prompt needs an attachment", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", {
      displayName: "Empty prompt",
      program: fakeProgram,
    })

    await expect(host.prompt(id, { message: "" })).rejects.toThrow(
      "needs words or an attachment",
    )
  })

  test("a prompt claims its uploaded files until the conversation is killed", async () => {
    let now = 1_000
    const { host, files } = await world({
      now: () => now,
      temporaryLeaseMs: 100,
    })
    const { id } = await host.spawnInto("workers", {
      displayName: "Claimed attachment",
      program: fakeProgram,
    })
    const uploaded = await files.upload({
      machine: "local",
      name: "claimed.txt",
      mimeType: "text/plain",
      sizeBytes: 5,
      data: "aGVsbG8=",
    })

    await host.prompt(id, { message: "Read this.", attachments: [uploaded] })
    now += 101
    await files.collect()
    await expect(files.resolve(uploaded)).resolves.toBeString()

    await host.kill(id)
    await expect(files.resolve(uploaded)).rejects.toThrow("no longer available")
  })

  test("spawn stands a child, records the run, and settles to idle", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", {
      displayName: "First conversation",
      program: fakeProgram,
      prompt: "hello there",
    })

    const record = recordOf(writer, id)
    expect(record?.run?.kind).toBe("conversation")
    expect(record?.terminal).toBe("fake-pi")
    expect(record?.terminalSessionId).toBeNull()
    if (record?.run?.kind !== "conversation") throw new Error("unreachable")
    expect(record.run.sessionFile).toContain(`${id}.jsonl`)
    /* The credential is in the record and never in the launch. */
    expect(JSON.stringify(record.launch)).not.toContain(record.token)

    await until(
      () =>
        recordOf(writer, id)?.run?.kind === "conversation" &&
        (recordOf(writer, id)!.run as { summary: { status: string } }).summary
          .status === "idle" &&
        (host.transcript(id)?.messages.length ?? 0) >= 2
          ? true
          : undefined,
      "the settle reconcile",
    )
    expect(JSON.stringify(host.transcript(id)?.messages)).toContain(
      "You said: hello there",
    )
  })

  test("a resting draft survives daemon restart and clears without a tombstone", async () => {
    const { host, writer, directory } = await world()
    const id = "sess-draft"
    await writer.write((document) => ({
      ...document,
      contexts: document.contexts.map((context) =>
        context.id === "workers"
          ? {
              ...context,
              sessions: [
                {
                  id,
                  displayName: "Draft keeper",
                  alive: false,
                  machine: "local",
                  terminal: "fake-pi",
                  terminalSessionId: null,
                  token: "draft-token",
                  launch: { executable: "bun" },
                  card: { context: null, agent: null },
                  run: {
                    kind: "conversation" as const,
                    program: "fake-pi",
                    sessionFile: join(directory, "conversations", `${id}.jsonl`),
                    summary: {
                      status: "exited" as const,
                      revision: 0,
                      epoch: 1,
                      pendingRequests: 0,
                    },
                  },
                },
              ],
            }
          : context,
      ),
    }))

    await host.draft(id, "keep this thought")

    const standing = recordOf(writer, id)?.run
    if (standing?.kind !== "conversation") throw new Error("unreachable")
    expect(standing.draft).toBe("keep this thought")
    await expect(
      host.draft(
        id,
        "🙂".repeat(Math.floor(CONVERSATION_DRAFT_MAX_BYTES / 4) + 1),
      ),
    ).rejects.toThrow(/UTF-8 bytes/)

    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()
    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    const resting = recordOf(rebooted.writer, id)?.run
    if (resting?.kind !== "conversation") throw new Error("unreachable")
    expect(resting.draft).toBe("keep this thought")

    await rebooted.host.draft(id, "")
    const cleared = recordOf(rebooted.writer, id)?.run
    if (cleared?.kind !== "conversation") throw new Error("unreachable")
    expect(Object.hasOwn(cleared, "draft")).toBe(false)
  })

  test("fork replaces the active session file, restores the chosen prompt, and revives on the branch", async () => {
    const { host, writer, directory } = await world()
    const { id } = await host.spawnInto("workers", {
      displayName: "Branching conversation",
      program: fakeProgram,
      prompt: "first attempt",
    })
    await until(
      () => host.transcript(id)?.forkMessages[0],
      "the first fork point",
    )

    const before = recordOf(writer, id)
    if (before?.run?.kind !== "conversation") throw new Error("unreachable")
    const previousFile = before.run.sessionFile
    const point = host.transcript(id)!.forkMessages[0]!
    const lines: Parameters<Parameters<typeof host.subscribe>[1]>[0][] = []
    const unsubscribe = host.subscribe(id, (line) => lines.push(line))

    const forked = await host.fork(id, point.entryId)

    expect(forked).toEqual({ cancelled: false, text: "first attempt" })
    const after = recordOf(writer, id)
    if (after?.run?.kind !== "conversation") throw new Error("unreachable")
    expect(after.run.sessionFile).not.toBe(previousFile)
    expect(after.launch.args).toContain(after.run.sessionFile)
    expect(after.launch.args).not.toContain(previousFile)
    expect(after.run.summary.epoch).toBe(2)
    expect(host.transcript(id)?.messages).toEqual([])
    expect(lines.some((line) => line.type === "hello" && line.epoch === 2)).toBe(true)
    unsubscribe()

    await host.prompt(id, { message: "edited first attempt" })
    await until(
      () =>
        JSON.stringify(host.transcript(id)?.messages).includes(
          "You said: edited first attempt",
        )
          ? true
          : undefined,
      "the forked settle",
    )
    expect(JSON.stringify(host.transcript(id)?.messages)).not.toContain(
      "You said: first attempt",
    )

    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()
    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    await rebooted.host.revive(id)
    expect(JSON.stringify(rebooted.host.transcript(id)?.messages)).toContain(
      "You said: edited first attempt",
    )
    expect(JSON.stringify(rebooted.host.transcript(id)?.messages)).not.toContain(
      "You said: first attempt",
    )
  })

  test("a dialog is waiting on the board; the answer takes it back", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", {
      displayName: "Asker",
      program: fakeProgram,
      prompt: "ask me something",
    })

    await until(
      () => {
        const run = recordOf(writer, id)?.run
        return run?.kind === "conversation" && run.summary.status === "waiting"
          ? host.transcript(id)?.pendingRequests[0] : undefined
      },
      "the durable confirm dialog",
    )
    const waiting = recordOf(writer, id)
    if (waiting?.run?.kind !== "conversation") throw new Error("unreachable")
    expect(waiting.run.summary.status).toBe("waiting")
    expect(waiting.run.summary.pendingRequests).toBe(1)

    const request = host.transcript(id)!.pendingRequests[0]!
    await host.respond(id, request.id, { confirmed: true })
    await until(
      () =>
        (recordOf(writer, id)!.run as { summary: { status: string } }).summary
          .status === "idle"
          ? true
          : undefined,
      "the answered settle",
    )
    expect(JSON.stringify(host.transcript(id)?.messages)).toContain(
      "You said yes.",
    )
    /* Answering a dialog pi no longer holds is a refusal, not a shrug. */
    await expect(host.respond(id, request.id, { confirmed: true })).rejects.toThrow(
      /not pending/,
    )
  })

  test("a setStatus line rides the summary as the agent's hand (S9)", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", {
      displayName: "Narrator",
      program: fakeProgram,
      prompt: "narrate your work",
    })
    await until(() => {
      const record = recordOf(writer, id)
      return record?.run?.kind === "conversation" &&
        record.run.summary.statusLine === "tending the garden"
        ? true
        : undefined
    }, "the status line on the record")
    expect(host.transcript(id)?.widgets).toEqual([])
  })

  test("a spawn's link lands in the record's own commit, and leaves with a child that never stood", async () => {
    const { host, writer } = await world()
    const { id: planner } = await host.spawnInto("workers", {
      displayName: "Planner",
      program: fakeProgram,
    })
    await writer.write((document: StateDocument) => ({
      ...document,
      contexts: document.contexts.map((context) => ({
        ...context,
        sessions: context.sessions.map((session) =>
          session.id === planner && session.run?.kind === "conversation"
            ? {
                ...session,
                run: {
                  ...session.run,
                  boards: {
                    plan: {
                      revision: 1,
                      shapes: [{ id: "w", kind: "rect" as const, x: 0, y: 0, w: 100, h: 40 }],
                    },
                  },
                },
              }
            : session,
        ),
      })),
    }))
    const boardOf = () => {
      const run = recordOf(writer, planner)?.run
      if (run?.kind !== "conversation") throw new Error("unreachable")
      return run.boards?.plan
    }
    const before = writer.current().revision
    const { id } = await host.spawnInto("workers", {
      displayName: "Worker",
      program: fakeProgram,
      link: { session: planner, board: "plan", shape: "w" },
    })
    /* One accept: the revision that carries the record carries the link. */
    const accepted = writer.current()
    expect(recordOf(writer, id)).toBeDefined()
    expect(boardOf()?.shapes[0]?.link).toEqual({ session: id })
    expect(accepted.revision).toBeGreaterThan(before)
    await host.kill(id)
    await writer.write((document: StateDocument) => unlinkSessionInDocument(document, id))
    expect("link" in (boardOf()?.shapes[0] ?? {})).toBe(false)

    /* A child that never stands takes its record AND its link back. */
    await expect(
      host.spawnInto("workers", {
        displayName: "Stillborn",
        program: { id: "nope", command: () => ({ executable: "/nonexistent/tend-no-such-agent", args: [] }) },
        link: { session: planner, board: "plan", shape: "w" },
      }),
    ).rejects.toThrow()
    expect(
      writer.current().contexts[0]!.sessions.map((session) => session.displayName),
    ).toEqual(["Planner"])
    expect("link" in (boardOf()?.shapes[0] ?? {})).toBe(false)
  })

  test("kill removes the record and keeps the transcript file", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", {
      displayName: "Short-lived",
      program: fakeProgram,
      prompt: "hello",
    })
    await until(
      () => ((host.transcript(id)?.messages.length ?? 0) >= 2 ? true : undefined),
      "the settle",
    )
    const record = recordOf(writer, id)
    if (record?.run?.kind !== "conversation") throw new Error("unreachable")
    const sessionFile = record.run.sessionFile

    await host.kill(id)
    expect(recordOf(writer, id)).toBeUndefined()
    expect(host.transcript(id)).toBeUndefined()
    expect(await Bun.file(sessionFile).exists()).toBe(true)
  })

  test("permanent archived deletion removes the transcript and uploaded attachments", async () => {
    const { host, writer, files } = await world()
    const { id } = await host.spawnInto("workers", {
      displayName: "Erase fully",
      program: fakeProgram,
    })
    const uploaded = await files.upload({
      machine: "local",
      name: "erase.txt",
      mimeType: "text/plain",
      sizeBytes: 5,
      data: "aGVsbG8=",
    })
    await host.prompt(id, {
      message: "Keep this only until deletion.",
      attachments: [uploaded],
    })
    await until(
      () => ((host.transcript(id)?.messages.length ?? 0) >= 2 ? true : undefined),
      "the settle",
    )
    const record = recordOf(writer, id)
    if (record?.run?.kind !== "conversation") throw new Error("unreachable")
    const sessionFile = record.run.sessionFile
    expect(await Bun.file(sessionFile).exists()).toBe(true)
    await expect(files.resolve(uploaded)).resolves.toBeString()
    const lines: string[] = []
    host.subscribe(id, (line) => lines.push(line.type))

    await host.rest(id)
    lines.length = 0
    await host.deleteArchived(id, sessionFile)

    expect(lines).toEqual(["end"])
    expect(await Bun.file(sessionFile).exists()).toBe(false)
    await expect(files.resolve(uploaded)).rejects.toThrow("no longer available")
  })

  test("a daemon upgrade drains its pi child rather than orphaning it, and the next boot reports the session gone", async () => {
    /* CS-04: the remote unit keeps `KillMode=process`, so systemd signals
       only the daemon; the daemon's own drain is what stops its pi child.
       A child that survived the drain would run on with nobody reading its
       stdio — the silent loss the audit found. */
    const children: Bun.Subprocess<"pipe", "pipe", "pipe">[] = []
    const { host, writer, directory } = await world({ spawnProcess: input => {
      const child = Bun.spawn([input.executable, ...input.args], { cwd: input.cwd, env: input.env,
        stdin: "pipe", stdout: "pipe", stderr: "pipe" })
      children.push(child)
      return child
    } })
    const { id } = await host.spawnInto("workers", {
      displayName: "Upgraded",
      program: fakeProgram,
      prompt: "still here?",
    })
    await until(
      () => ((host.transcript(id)?.messages.length ?? 0) >= 2 ? true : undefined),
      "the settle",
    )
    const child = children[0]!
    expect(child.exitCode).toBeNull()
    expect(recordOf(writer, id)?.alive).toBe(true)

    /* SIGTERM to the old daemon: the drain, then the writer. */
    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()
    /* The child is reaped, not orphaned. */
    expect(await child.exited).not.toBeNull()
    expect(() => process.kill(child.pid, 0)).toThrow()

    /* The new build boots on the same state and says the session is gone. */
    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    const resting = recordOf(rebooted.writer, id)
    expect(resting?.alive).toBe(false)
    if (resting?.run?.kind !== "conversation") throw new Error("unreachable")
    expect(resting.run.summary.status).toBe("exited")
    expect(resting.run.restedByDaemon).toBe(true)
    /* And revive brings it back whole, from the session file — the
       product consequence: an in-flight turn is lost, the conversation is not. */
    await rebooted.host.revive(id)
    await until(
      () => (recordOf(rebooted.writer, id)?.alive === true ? true : undefined),
      "the revive",
    )
    expect(children).toHaveLength(1)
    const revivedRun = recordOf(rebooted.writer, id)?.run
    if (revivedRun?.kind !== "conversation") throw new Error("unreachable")
    expect(revivedRun.restedByDaemon).toBeUndefined()
  })

  test("a daemon restart rests every conversation; revive resumes it whole", async () => {
    const { host, writer, directory } = await world()
    const { id } = await host.spawnInto("workers", {
      displayName: "Survivor",
      program: fakeProgram,
      prompt: "remember this line",
    })
    await until(
      () => ((host.transcript(id)?.messages.length ?? 0) >= 2 ? true : undefined),
      "the settle",
    )
    const before = recordOf(writer, id)!
    expect(before.alive).toBe(true)

    /* The daemon dies: children go with it, the document stays. */
    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()

    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    const resting = recordOf(rebooted.writer, id)
    expect(resting?.alive).toBe(false)
    if (resting?.run?.kind !== "conversation") throw new Error("unreachable")
    expect(resting.run.summary.status).toBe("exited")
    expect(resting.run.summary.pendingRequests).toBe(0)
    /* The record remembers it was the daemon that rested it — the boot
       sweep's whole evidence. */
    expect(resting.run.restedByDaemon).toBe(true)
    /* Resting means unreachable for verbs that need a child. */
    await expect(
      rebooted.host.prompt(id, { message: "anyone home?" }),
    ).rejects.toThrow(/resting/)

    /* But the transcript is durable (D5): the fresh daemon reads it off
       the session file with no child and no model call. */
    const restingRun = recordOf(rebooted.writer, id)?.run
    if (restingRun?.kind !== "conversation") throw new Error("unreachable")
    const restingItems = await rebooted.host.readRestingTranscript(
      restingRun.sessionFile,
    )
    expect(JSON.stringify(restingItems)).toContain(
      "You said: remember this line",
    )
    expect(restingItems.messageEntryIds.some((entryId) => entryId !== null)).toBe(
      true,
    )
    expect(restingItems.forkMessages[0]?.text).toBe("remember this line")

    await rebooted.host.revive(id)
    const revived = recordOf(rebooted.writer, id)
    expect(revived?.alive).toBe(true)
    expect(revived?.token).not.toBe(before.token)
    if (revived?.run?.kind !== "conversation") throw new Error("unreachable")
    expect(revived.run.summary.epoch).toBe(2)
    /* The transcript came back from the session file, no model involved. */
    expect(JSON.stringify(rebooted.host.transcript(id)?.messages)).toContain(
      "You said: remember this line",
    )

    /* And the revived child still answers. */
    await rebooted.host.prompt(id, { message: "again" })
    await until(
      () =>
        JSON.stringify(rebooted.host.transcript(id)?.messages).includes(
          "You said: again",
        )
          ? true
          : undefined,
      "the second settle",
    )
  })

  test("a spawn wears its model and thinking level, and every revive re-wears them", async () => {
    const { host, writer, directory } = await world()
    const { id } = await host.spawnInto("workers", {
      displayName: "Dressed",
      program: fakeProgram,
      prompt: "hello",
      model: { provider: "fake", modelId: "fancy" },
      thinkingLevel: "low",
    })
    await until(
      () => ((host.transcript(id)?.messages.length ?? 0) >= 2 ? true : undefined),
      "the settle",
    )
    const record = recordOf(writer, id)
    if (record?.run?.kind !== "conversation") throw new Error("unreachable")
    expect(record.run.configured).toEqual({
      model: { provider: "fake", modelId: "fancy" },
      thinkingLevel: "low",
    })
    expect(JSON.stringify(host.transcript(id)?.model)).toContain("fancy")
    expect(host.transcript(id)?.thinkingLevel).toBe("low")

    /* The daemon dies; the revived lane wears the same clothes — never the
       profile default a fresh child boots with. */
    await host.stop()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()
    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    await rebooted.host.revive(id)
    expect(JSON.stringify(rebooted.host.transcript(id)?.model)).toContain(
      "fancy",
    )
    expect(rebooted.host.transcript(id)?.thinkingLevel).toBe("low")
  })

  test("the daemon's mark: stamped when the daemon rests a child, left off an already-resting record, cleared by the attempt to revive", async () => {
    const { host, writer, directory } = await world()
    const { id: survivor } = await host.spawnInto("workers", {
      displayName: "Survivor",
      program: fakeProgram,
      prompt: "hello",
    })
    const { id: sleeper } = await host.spawnInto("workers", {
      displayName: "Sleeper",
      program: fakeProgram,
      prompt: "hello",
    })
    /* A person rests the sleeper before the daemon goes: not the daemon's
       doing, so no mark — the next boot leaves it be. */
    await host.rest(sleeper)
    const runOf = (target: string) => {
      const record = recordOf(writer, target)
      if (record?.run?.kind !== "conversation") throw new Error("unreachable")
      return record.run
    }
    expect(runOf(sleeper).restedByDaemon).toBeUndefined()

    /* A graceful stop reconciles too: the survivor was alive, so it is marked. */
    await host.stop()
    expect(runOf(survivor).restedByDaemon).toBe(true)
    expect(runOf(sleeper).restedByDaemon).toBeUndefined()
    await writer.close()
    for (const entry of worlds.splice(0)) await entry.runtime.dispose()

    /* The next daemon's reconcile changes nothing about either. */
    const rebooted = await rebootedWorld(directory)
    await rebooted.host.bootReconcile()
    const rebootedRunOf = (target: string) => {
      const record = recordOf(rebooted.writer, target)
      if (record?.run?.kind !== "conversation") throw new Error("unreachable")
      return record.run
    }
    expect(rebootedRunOf(survivor).restedByDaemon).toBe(true)
    expect(rebootedRunOf(sleeper).restedByDaemon).toBeUndefined()

    /* Reviving clears it; so does resting again afterwards (nothing to clear). */
    await rebooted.host.revive(survivor)
    expect(rebootedRunOf(survivor).restedByDaemon).toBeUndefined()
    expect(recordOf(rebooted.writer, survivor)?.alive).toBe(true)
    await rebooted.host.rest(survivor)
    expect(rebootedRunOf(survivor).restedByDaemon).toBeUndefined()
    /* A killed record is gone, mark and all. */
    await rebooted.host.kill(sleeper)
    expect(recordOf(rebooted.writer, sleeper)).toBeUndefined()
  })

  test("configuring a resting conversation dresses the next revive", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", {
      displayName: "Redressed",
      program: fakeProgram,
      prompt: "hello",
    })
    await until(
      () => ((host.transcript(id)?.messages.length ?? 0) >= 2 ? true : undefined),
      "the settle",
    )
    await host.rest(id)
    /* The lane is resting: the change lands on the record alone. */
    await host.configure(id, { model: { provider: "fake", modelId: "later" } })
    const resting = recordOf(writer, id)
    if (resting?.run?.kind !== "conversation") throw new Error("unreachable")
    expect(resting.run.configured).toEqual({
      model: { provider: "fake", modelId: "later" },
    })
    /* Compaction needs a live child, and says so. */
    await expect(host.configure(id, { compact: true })).rejects.toThrow(
      /resting/,
    )

    await host.revive(id)
    expect(JSON.stringify(host.transcript(id)?.model)).toContain("later")
  })

  test("compaction is visible until pi finishes it", async () => {
    const { host, writer } = await world()
    const release = join(fixtureDirectory("tend-compact-release-"), "release")
    const { id } = await host.spawnInto("workers", {
      displayName: "Long context",
      program: slowCompactProgram(release),
      prompt: "hello",
    })
    await until(
      () => (host.transcript(id)?.status === "idle" ? true : undefined),
      "the initial settle",
    )
    const lines: Parameters<Parameters<typeof host.subscribe>[1]>[0][] = []
    const unsubscribe = host.subscribe(id, (line) => lines.push(line))

    /* Pi holds the compaction until the test has looked; the window is
       the test's, not a timer's. */
    const compact = host.configure(id, { compact: true })
    /* Observed here too, so a failed assertion below cannot leave it unheard. */
    void compact.catch(() => undefined)
    try {
      await until(
        () => (host.transcript(id)?.status === "compacting" ? true : undefined),
        "the compacting state",
      )
      /* The durable record follows the live state; while pi holds the
         compaction it must come to say so too. */
      await until(() => {
        const during = recordOf(writer, id)
        return during?.run?.kind === "conversation" && during.run.summary.status === "compacting" ? true : undefined
      }, "the durable compacting state")
      expect(
        lines.some(
          (line) =>
            line.type === "snapshot" && line.state.status === "compacting",
        ),
      ).toBe(true)
      await expect(host.prompt(id, { message: "too soon" })).rejects.toThrow(
        /Wait for compaction/,
      )
    } finally {
      await writeFile(release, "")
    }

    await compact
    expect(host.transcript(id)?.status).toBe("idle")
    expect(JSON.stringify(host.transcript(id)?.messages)).toContain(
      "The earlier conversation established: hello",
    )
    expect(
      host
        .transcript(id)
        ?.messages.some(
          (message) =>
            typeof message === "object" &&
            message !== null &&
            (message as { role?: string }).role === "compactionSummary",
        ),
    ).toBe(true)
    await host.prompt(id, {
      message: "first after compaction",
    })
    await host.prompt(id, {
      message: "second after compaction",
      mode: "followUp",
    })
    await until(
      () => {
        const transcript = JSON.stringify(host.transcript(id)?.messages)
        return transcript?.includes("first after compaction") === true &&
          transcript.includes("second after compaction")
          ? true
          : undefined
      },
      "the prompt and queued follow-up after compaction",
    )
    /* The follow-up's words reach the transcript before pi says its turn
       has ended, and the durable record follows the live state after that:
       the record coming back to idle is waited for, not read at once. */
    await until(() => {
      const after = recordOf(writer, id)
      return after?.run?.kind === "conversation" && after.run.summary.status === "idle" ? true : undefined
    }, "the durable idle state after the follow-up")
    unsubscribe()
  })

  test("daemon stop cancels compaction instead of waiting for its model timeout", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", {
      displayName: "Long context",
      program: longCompactProgram,
      prompt: "hello",
    })
    await until(
      () => (host.transcript(id)?.status === "idle" ? true : undefined),
      "the initial settle",
    )
    const compact = host.configure(id, { compact: true }).catch((error) => error)
    await until(
      () => (host.transcript(id)?.status === "compacting" ? true : undefined),
      "the compacting state",
    )

    const stopped = await Promise.race([
      host.stop().then(() => true),
      new Promise<false>((resolve) => setTimeout(() => resolve(false), 2_000)),
    ])
    expect(stopped).toBe(true)
    expect(await compact).toBeInstanceOf(Error)
  })

  test("a spawn whose model the agent refuses did not happen", async () => {
    const { host, writer } = await world()
    await expect(
      host.spawnInto("workers", {
        displayName: "Refused",
        program: fakeProgram,
        prompt: "hello",
        model: { provider: "fake", modelId: "refused" },
      }),
    ).rejects.toThrow(/refused its configuration/)
    expect(
      writer.current().contexts.flatMap((context) => context.sessions),
    ).toHaveLength(0)
  })

  test("a child dying on its own rests the record with its exit note", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", {
      displayName: "Doomed",
      program: fakeProgram,
    })
    /* The scripted crash: mid-turn, no settle, no goodbye. */
    await host.prompt(id, { message: "die now" })
    await until(
      () => (recordOf(writer, id)?.alive === false ? true : undefined),
      "the crash to land on the record",
    )
    const rested = recordOf(writer, id)
    if (rested?.run?.kind !== "conversation") throw new Error("unreachable")
    expect(rested.run.summary.status).toBe("exited")
    /* The transcript is not retained past exit: the durable record and the
       session file serve later readers, and the daemon's memory stays flat. */
    expect(host.transcript(id)).toBeUndefined()
  })

  test("subscribers get hello, snapshot, then progress; the settle re-snapshots", async () => {
    const { host } = await world()
    const { id } = await host.spawnInto("workers", {
      displayName: "Watched",
      program: fakeProgram,
    })
    const lines: string[] = []
    let settledSnapshots = 0
    const unsubscribe = host.subscribe(id, (line) => {
      lines.push(line.type)
      if (line.type === "snapshot" && line.state.messages.length >= 2) {
        settledSnapshots += 1
      }
    })
    expect(lines.slice(0, 2)).toEqual(["hello", "snapshot"])

    await host.prompt(id, { message: "paint me" })
    await until(
      () => (settledSnapshots > 0 ? true : undefined),
      "the reconcile snapshot",
    )
    expect(lines).toContain("progress")
    unsubscribe()
  })
})


describe("conversation scope ownership", () => {
  const child = new URL("./test-support/pi-lifecycle-child.ts", import.meta.url).pathname
  const program = (directory: string, ...flags: string[]): AgentProgramSpawn => ({ id: "lifecycle-fixture",
    command: () => ({ executable: process.execPath, args: [child, "--control-directory", directory, ...flags] }) })
  const waitFile = async (path: string) => {
    const deadline = Date.now() + 5_000
    while (!await Bun.file(path).exists()) { if (Date.now() > deadline) throw new Error(`Missing fixture evidence: ${path}`); await Bun.sleep(5) }
    return Bun.file(path).text()
  }
  test.each(["host stop", "root close"] as const)("subscription churn retires cancelled listeners while standing listeners follow revive epochs through %s", async retirement => {
    const { host, runtime, owner } = await world()
    expect(owner.activeChildren).toBeGreaterThan(0)
    const { id } = await host.spawnInto("workers", { displayName: "Subscriptions", program: fakeProgram })
    const cancelled: string[] = []
    for (let iteration = 0; iteration < 20; iteration += 1) {
      const unsubscribe = host.subscribe(id, line => cancelled.push(line.type))
      unsubscribe()
      unsubscribe()
    }
    const greetings = cancelled.length
    const lines: Parameters<Parameters<typeof host.subscribe>[1]>[0][] = []
    host.subscribe(id, line => lines.push(line))
    await host.rest(id)
    await host.revive(id)
    expect(lines.filter(line => line.type === "hello")).toEqual([{ type: "hello", epoch: 1 }, { type: "hello", epoch: 2 }])
    expect(cancelled).toHaveLength(greetings)
    if (retirement === "host stop") await host.stop()
    else await runtime.dispose()
    expect(lines.some(line => line.type === "end")).toBe(false)
    expect(() => host.subscribe(id, () => {})).toThrow(/stopp/i)
    expect(owner.activeChildren).toBe(0)
  })
  test("root shutdown joins an unadopted probe and rolls back its published record", async () => {
    const { host, writer, runtime, directory } = await world()
    const control = fixtureDirectory("tend-conversation-pending-")
    const pending = host.spawnInto("workers", { displayName: "Pending probe", program: program(control, "--hold-probe") })
    void pending.catch(() => {})
    const pid = Number(await waitFile(join(control, "pid")))
    await waitFile(join(control, "held"))
    expect(writer.current().contexts[0]?.sessions).toHaveLength(1)
    await runtime.dispose()
    await expect(pending).rejects.toThrow(/exit|stopp/i)
    expect(() => process.kill(pid, 0)).toThrow()
    expect(writer.current().contexts[0]?.sessions).toEqual([])
    expect(readdirSync(join(directory, "conversations"))).toEqual([])
  })

  test("failed child custody drains other children and keeps the uncertain session record", async () => {
    const failure = new Error("fixture exit observation failed")
    const children: Bun.Subprocess<"pipe", "pipe", "pipe">[] = []
    const { host, writer, runtime } = await world({ spawnProcess: input => {
      const child = Bun.spawn([input.executable, ...input.args], { cwd: input.cwd, env: input.env,
        stdin: "pipe", stdout: "pipe", stderr: "pipe" })
      children.push(child)
      return children.length === 1 ? { stdin: child.stdin, stdout: child.stdout, stderr: child.stderr,
        kill: signal => child.kill(signal), exited: child.exited.then(() => { throw failure }) } : child
    } })
    const first = await host.spawnInto("workers", { displayName: "Uncertain custody", program: fakeProgram })
    await host.spawnInto("workers", { displayName: "Other child", program: fakeProgram })
    const flatten = (error: unknown): unknown[] => error instanceof AggregateError ? error.errors.flatMap(flatten) : [error]
    expect(flatten(await host.stop().catch(error => error))).toEqual([failure])
    expect(flatten(await runtime.dispose().catch(error => error))).toEqual([failure])
    expect(recordOf(writer, first.id)?.alive).toBe(true)
    for (const child of children) {
      expect(await child.exited).not.toBeNull()
      expect(child.stdout.locked).toBe(false)
      expect(child.stderr.locked).toBe(false)
    }
    worlds.splice(worlds.findIndex(world => world.runtime === runtime), 1)
    await writer.close()
  })

  test("per-session FIFO leaves other sessions and abort outside the held control gate", async () => {
    const { host, writer } = await world()
    const control = fixtureDirectory("tend-conversation-fifo-")
    const { id } = await host.spawnInto("workers", { displayName: "Held control", program: program(control, "--hold-compact") })
    const compact = host.configure(id, { compact: true })
    await waitFile(join(control, "held"))
    const first = host.draft(id, "first"), second = host.draft(id, "second")
    const other = await host.spawnInto("workers", { displayName: "Independent", program: fakeProgram })
    expect(other.id).not.toBe(id)
    await host.abort(id)
    await Promise.all([compact, first, second])
    expect(await Bun.file(join(control, "release")).text()).toBe("abort")
    const run = recordOf(writer, id)?.run
    expect(run?.kind === "conversation" ? run.draft : undefined).toBe("second")
    expect(host.transcript(id)?.status).toBe("idle")
  })

  test.each(["move", "retire activation"] as const)("queued configuration refuses authority lost to %s before sending a model command", async loss => {
    const { host, writer, runtime, directory } = await world()
    const control = fixtureDirectory("tend-configure-authority-")
    const agent = program(control, "--hold-compact")
    const sessions = createSessionHost({ scope: runtime.scope("services"), writer, socketPath: join(directory, "daemon.sock") })
    sessions.wireConversations(host)
    sessions.wireHosting({
      declaredFacts: () => ({ machine: "local", terminal: "unused", agent: agent.id }),
      agentProgram: () => agent,
      runArrival: async () => {},
      declaresSessionLifecycle: () => false,
      runSessionRemoval: async () => {},
      runSessionRestore: async () => {},
    })
    await writer.write(document => ({ ...document, contexts: [...document.contexts, {
      ...document.contexts[0]!, id: "destination", title: "Destination", sessions: [],
    }] }))
    const { id } = await host.spawnInto("workers", { displayName: "Queued configuration", program: agent })
    let revoked = false
    const tend = makeTendHandle({ contextId: "workers", writer,
      sessionVerbs: lease => sessions.verbsFor("workers", lease), revoked: () => revoked })
    const compact = host.configure(id, { compact: true })
    await waitFile(join(control, "held"))
    const configured = tend.sessions.configure({ id, model: { provider: "fixture", modelId: "obsolete" } }).then(
      () => ({ accepted: true as const }), error => ({ accepted: false as const, error }))
    try {
      if (loss === "move") await sessions.userVerbs().move(id, "destination")
      else revoked = true
    } finally { await Bun.write(join(control, "release"), "authority changed") }
    await compact
    const outcome = await configured
    const requests = (await Bun.file(join(control, "requests")).text()).trim().split("\n")
    expect(requests.filter(request => request === "set_model")).toEqual([])
    expect(outcome.accepted).toBe(false)
    if (!outcome.accepted) expect(String(outcome.error)).toMatch(loss === "move" ? /own sessions|belongs/ : /retired activation/)
    const record = recordOf(writer, id)
    expect(record?.run?.kind === "conversation" ? record.run.configured : undefined).toBeUndefined()
    // The current owner can still configure after the old request was refused.
    const currentContextId = loss === "move" ? "destination" : "workers"
    const currentHandle = makeTendHandle({ contextId: currentContextId, writer,
      sessionVerbs: lease => sessions.verbsFor(currentContextId, lease) })
    await currentHandle.sessions.configure({ id, model: { provider: "fixture", modelId: "current" } })
    const current = recordOf(writer, id)
    expect(current?.run?.kind === "conversation" ? current.run.configured?.model?.modelId : undefined).toBe("current")
  })

  test.each(["move", "retire activation"] as const)("an already admitted model command records its actual outcome after %s", async loss => {
    const { host, writer, runtime, directory } = await world()
    const control = fixtureDirectory("tend-configure-admitted-")
    const agent = program(control, "--hold-model")
    const sessions = createSessionHost({ scope: runtime.scope("services"), writer, socketPath: join(directory, "daemon.sock") })
    sessions.wireConversations(host)
    sessions.wireHosting({
      declaredFacts: () => ({ machine: "local", terminal: "unused", agent: agent.id }),
      agentProgram: () => agent,
      runArrival: async () => {},
      declaresSessionLifecycle: () => false,
      runSessionRemoval: async () => {},
      runSessionRestore: async () => {},
    })
    await writer.write(document => ({ ...document, contexts: [...document.contexts, {
      ...document.contexts[0]!, id: "destination", title: "Destination", sessions: [],
    }] }))
    const { id } = await host.spawnInto("workers", { displayName: "Admitted configuration", program: agent })
    let revoked = false
    const tend = makeTendHandle({ contextId: "workers", writer,
      sessionVerbs: lease => sessions.verbsFor("workers", lease), revoked: () => revoked })
    const configured = tend.sessions.configure({ id, model: { provider: "fixture", modelId: "accepted" } })
    void configured.catch(() => {})
    expect(await waitFile(join(control, "held"))).toBe("set_model")
    try {
      if (loss === "move") await sessions.userVerbs().move(id, "destination")
      else revoked = true
    } finally { await Bun.write(join(control, "release"), "authority changed after dispatch") }
    await configured
    const requests = (await Bun.file(join(control, "requests")).text()).trim().split("\n")
    expect(requests.filter(request => request === "set_model")).toHaveLength(1)
    const record = recordOf(writer, id)
    expect(record?.run?.kind === "conversation" ? record.run.configured?.model?.modelId : undefined).toBe("accepted")
  })

  test("shutdown refuses queued controls and joins the active compaction before resting", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", { displayName: "Closing control", program: longCompactProgram })
    const compact = host.configure(id, { compact: true })
    void compact.catch(() => {})
    await until(() => host.transcript(id)?.status === "compacting" ? true : undefined, "compaction")
    const draft = host.draft(id, "must not commit")
    void draft.catch(() => {})
    await host.stop()
    await expect(compact).rejects.toThrow()
    await expect(draft).rejects.toThrow(/stopp/i)
    const record = recordOf(writer, id)!
    expect(record.alive).toBe(false)
    expect(record.run?.kind === "conversation" ? record.run.draft : undefined).not.toBe("must not commit")
    expect(record.run?.kind === "conversation" ? record.run.restedByDaemon : undefined).toBe(true)
  })

  test("a compaction refresh cannot erase the next turn while its facts are in flight", async () => {
    const { host } = await world()
    const control = fixtureDirectory("tend-compaction-race-")
    const { id } = await host.spawnInto("workers", { displayName: "Compaction race", program: program(control, "--compaction-race") })
    await host.prompt(id, { message: "compact then send" })
    await until(() => JSON.stringify(host.transcript(id)?.messages).includes("new turn after compaction") ? true : undefined, "new prompt")
    await Bun.write(join(control, "release"), "release")
    await waitFile(join(control, "old-replied"))
    await host.agentInfo(id)
    expect(JSON.stringify(host.transcript(id)?.messages)).toContain("new turn after compaction")
    expect(host.transcript(id)?.status).toBe("running")
  })

  test("a late reconciliation cannot replace the newer whole transcript", async () => {
    const { host } = await world()
    const control = fixtureDirectory("tend-conversation-reconcile-")
    const { id } = await host.spawnInto("workers", { displayName: "Reconcile order", program: program(control, "--ordered-reconcile") })
    await host.prompt(id, { message: "double-settle" })
    await waitFile(join(control, "held"))
    await until(() => JSON.stringify(host.transcript(id)?.messages).includes("read-3") ? true : undefined, "newer reconcile")
    await Bun.write(join(control, "release"), "release")
    await waitFile(join(control, "old-replied"))
    await host.agentInfo(id)
    expect(JSON.stringify(host.transcript(id)?.messages)).toContain("read-3")
    expect(JSON.stringify(host.transcript(id)?.messages)).not.toContain("read-2")
  })
})

test.each(["success", "fail", "abort"])("extension-triggered compaction publishes its %s lifecycle without a compact RPC", async (outcome) => {
  const { host } = await world()
  const { id } = await host.spawnInto("workers", { displayName: "Extension compaction", program: fakeProgram, prompt: "prior context" })
  await until(() => host.transcript(id)?.status === "idle" ? true : undefined, "initial settle")
  await host.prompt(id, { message: `extension compact:${outcome}` })
  await until(() => host.transcript(id)?.status === "compacting" ? true : undefined, "extension compaction start")
  await expect(host.prompt(id, { message: "premature" })).rejects.toThrow(/Wait for compaction/)
  await until(() => host.transcript(id)?.status === "idle" ? true : undefined, "extension compaction end")
  if (outcome === "success") {
    await until(() => JSON.stringify(host.transcript(id)?.messages).includes("compactionSummary") ? true : undefined, "compacted transcript without agent_settled")
  }
  await host.prompt(id, { message: "resume after compaction", mode: "followUp" })
  await until(() => JSON.stringify(host.transcript(id)?.messages).includes("resume after compaction") ? true : undefined, "resumed prompt")
})

/* Ledger 300 (2): a fork's answer names the file this session's transcript
   becomes — and the file a delete-forever will one day unlink. Membership in
   the store by name is not enough: the name must stand on a regular file of
   the store, never on a symlink pointing out of it. */
describe("the fork's transcript path", () => {
  test("only a regular file standing in the conversation store is taken", async () => {
    const store = fixtureDirectory("tend-fork-path-")
    const elsewhere = fixtureDirectory("tend-fork-outside-")
    const secret = join(elsewhere, "secret.jsonl")
    await Bun.write(secret, "not pi's\n")
    const held = join(store, "sess-a-fork-1.jsonl")
    await Bun.write(held, "")
    await Bun.write(join(store, "neighbour.jsonl"), "")

    expect(await isStoredTranscript(held, store)).toBe(true)
    /* Same directory by name, but the name stands on a link out of it. */
    const escape = join(store, "escape.jsonl")
    symlinkSync(secret, escape)
    expect(await isStoredTranscript(escape, store)).toBe(false)
    /* A link that stays inside the store is still not a file of its own. */
    const inward = join(store, "inward.jsonl")
    symlinkSync(join(store, "neighbour.jsonl"), inward)
    expect(await isStoredTranscript(inward, store)).toBe(false)
    /* A directory, a name that stands on nothing, and a file next door. */
    mkdirSync(join(store, "adir.jsonl"))
    expect(await isStoredTranscript(join(store, "adir.jsonl"), store)).toBe(false)
    expect(await isStoredTranscript(join(store, "gone.jsonl"), store)).toBe(false)
    expect(await isStoredTranscript(secret, store)).toBe(false)
    expect(await isStoredTranscript("", store)).toBe(false)
  })
})
