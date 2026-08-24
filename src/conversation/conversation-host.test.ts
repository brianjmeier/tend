import { afterEach, describe, expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { openStateWriter, type StateWriter } from "../state-writer"
import type { StateDocument } from "../state-document"
import {
  createConversationHost,
  type AgentProgramSpawn,
  type ConversationHost,
} from "./conversation-host"

const FAKE_PI = new URL("../../acceptance/agents/fake-pi.ts", import.meta.url)
  .pathname

const fakeProgram: AgentProgramSpawn = {
  id: "fake-pi",
  command: ({ sessionFile }) => ({
    executable: "bun",
    args: [FAKE_PI, "--mode", "rpc", "--session", sessionFile],
  }),
}

const worlds: { host: ConversationHost; writer: StateWriter }[] = []

const world = async (): Promise<{
  host: ConversationHost
  writer: StateWriter
  directory: string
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
  const host = createConversationHost({
    writer,
    socketPath: join(directory, "daemon.sock"),
    conversationsDirectory: join(directory, "conversations"),
  })
  worlds.push({ host, writer })
  return { host, writer, directory }
}

/** Reopen the same state directory as a fresh daemon would. */
const rebootedWorld = async (
  directory: string,
): Promise<{ host: ConversationHost; writer: StateWriter }> => {
  const writer = await openStateWriter({ stateDirectory: directory })
  const host = createConversationHost({
    writer,
    socketPath: join(directory, "daemon.sock"),
    conversationsDirectory: join(directory, "conversations"),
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

  test("a dialog is waiting on the board; the answer takes it back", async () => {
    const { host, writer } = await world()
    const { id } = await host.spawnInto("workers", {
      displayName: "Asker",
      program: fakeProgram,
      prompt: "ask me something",
    })

    await until(
      () => host.transcript(id)?.pendingRequests[0],
      "the confirm dialog",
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
