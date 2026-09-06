import { unlinkSessionInDocument } from "../sessions/session-boards"
import { afterEach, describe, expect, test } from "bun:test"
import { chmod } from "node:fs/promises"
import { mkdtempSync, readdirSync } from "node:fs"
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
  type AgentProgramSpawn,
  type ConversationHost,
} from "./conversation-host"

const FAKE_PI = new URL("../../../../tests/acceptance/agents/fake-pi.ts", import.meta.url)
  .pathname

const fakeProgram: AgentProgramSpawn = {
  id: "fake-pi",
  command: ({ sessionFile }) => ({
    executable: "bun",
    args: [FAKE_PI, "--mode", "rpc", "--session", sessionFile],
  }),
}

const slowCompactProgram: AgentProgramSpawn = {
  id: "fake-pi-slow-compact",
  command: ({ sessionFile }) => ({
    executable: "bun",
    args: [
      FAKE_PI,
      "--mode",
      "rpc",
      "--session",
      sessionFile,
      "--compact-delay-ms",
      "200",
    ],
  }),
}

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

const worlds: { host: ConversationHost; writer: StateWriter }[] = []

const world = async (fileOptions: {
  now?: () => number
  temporaryLeaseMs?: number
} = {}): Promise<{
  host: ConversationHost
  writer: StateWriter
  directory: string
  files: MachineFileStore
}> => {
  const directory = mkdtempSync(join(tmpdir(), "tend-conversation-"))
  const writer = await openStateWriter({ stateDirectory: directory })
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
    machineId: "local",
    directory: join(directory, "files"),
    ...fileOptions,
  })
  const host = createConversationHost({
    writer,
    socketPath: join(directory, "daemon.sock"),
    conversationsDirectory: join(directory, "conversations"),
    files,
  })
  worlds.push({ host, writer })
  return { host, writer, directory, files }
}

/** Reopen the same state directory as a fresh daemon would. */
const rebootedWorld = async (
  directory: string,
): Promise<{ host: ConversationHost; writer: StateWriter }> => {
  const writer = await openStateWriter({ stateDirectory: directory })
  const files = createMachineFileStore({
    machineId: "local",
    directory: join(directory, "files"),
  })
  const host = createConversationHost({
    writer,
    socketPath: join(directory, "daemon.sock"),
    conversationsDirectory: join(directory, "conversations"),
    files,
  })
  worlds.push({ host, writer })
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
  for (const { host, writer } of worlds.splice(0)) {
    await host.stop()
    await writer.close()
  }
})

describe("the conversation host", () => {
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
    const { writer, directory, files } = await world()
    const durable = createDurableDocument({
      initial: writer.current(),
      save: (next: StateDocument) => writeOwnerFile(join(directory, "state-document.json"), JSON.stringify(next), 0o600,
        async () => { throw new Error("directory sync failed") }),
    })
    const uncertainWriter: StateWriter = { ...writer, current: durable.current, write: durable.update, writeIfChanged: durable.update, close: durable.close }
    const host = createConversationHost({ writer: uncertainWriter, files, socketPath: join(directory, "uncertain.sock"), conversationsDirectory: join(directory, "conversations") })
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
    const restored = await openStateWriter({ stateDirectory: directory })
    expect(restored.current().contexts[0]?.sessions[0]?.run).toMatchObject({ files: { "source.md": expect.any(String) } })
    await restored.close()
    await expect(host.stop()).rejects.toBeInstanceOf(OwnerFileCommitUncertainError)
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
    worlds.splice(0)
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
    worlds.splice(0)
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
    worlds.splice(0)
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
    worlds.splice(0)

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
    worlds.splice(0)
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
    worlds.splice(0)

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
    const { id } = await host.spawnInto("workers", {
      displayName: "Long context",
      program: slowCompactProgram,
      prompt: "hello",
    })
    await until(
      () => (host.transcript(id)?.status === "idle" ? true : undefined),
      "the initial settle",
    )
    const lines: Parameters<Parameters<typeof host.subscribe>[1]>[0][] = []
    const unsubscribe = host.subscribe(id, (line) => lines.push(line))

    const compact = host.configure(id, { compact: true })
    await until(
      () => (host.transcript(id)?.status === "compacting" ? true : undefined),
      "the compacting state",
    )
    const during = recordOf(writer, id)
    if (during?.run?.kind !== "conversation") throw new Error("unreachable")
    expect(during.run.summary.status).toBe("compacting")
    expect(
      lines.some(
        (line) =>
          line.type === "snapshot" && line.state.status === "compacting",
      ),
    ).toBe(true)
    await expect(host.prompt(id, { message: "too soon" })).rejects.toThrow(
      /Wait for compaction/,
    )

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
    const after = recordOf(writer, id)
    if (after?.run?.kind !== "conversation") throw new Error("unreachable")
    expect(after.run.summary.status).toBe("idle")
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
