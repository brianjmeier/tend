/**
 * The conversation verbs over the real wire (chat-surface S3+S4): a fake-pi
 * child under daemon custody, spoken to through `/v1/rpc/sessions.*` as the
 * user, walled off from the agent credential, resting across a daemon
 * restart and resuming whole on revive.
 */

import { afterEach, describe, expect, test } from "bun:test"
import { readFile, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"

import type { AgentProgramSpawn } from "../../apps/daemon/src/conversations/conversation-host"
import {
  TEST_TIMEOUT_MS,
  archivedSessions,
  closeWorlds,
  expectOk,
  findSession,
  openWorld,
  installTerminal,
  region,
  rpc,
  until,
  type World,
} from "./world"

const HERE = dirname(Bun.fileURLToPath(import.meta.url))
const FAKE_PI = join(HERE, "agents", "fake-pi.ts")

const fakeProgram: AgentProgramSpawn = {
  id: "fake-pi",
  command: ({ sessionFile }) => ({
    executable: process.execPath,
    args: [FAKE_PI, "--mode", "rpc", "--session", sessionFile],
  }),
}

/** A context with no source tree behind it — a place to spawn into, its
 *  machine declaring both halves: the acceptance terminal and the fake
 *  agent program (chat-surface S6). `sections` adds optional context
 *  sections, e.g. a loop, beside the machine. */
const installBareContext = async (world: World, id: string, sections = ""): Promise<void> => {
  const directory = join(world.contextsRoot, id)
  const { import: terminalImport, terminal } = await installTerminal(world, directory)
  await writeFile(
    join(directory, "tend.context.ts"),
    `import { defineContext, local, type AgentProgram } from "tend"
${terminalImport}
const fakePi: AgentProgram = {
  id: "fake-pi",
  command: ({ sessionFile }: { sessionFile: string }) => ({
    executable: ${JSON.stringify(process.execPath)},
    args: [${JSON.stringify(FAKE_PI)}, "--mode", "rpc", "--session", sessionFile],
  }),
}

export default defineContext({
  id: ${JSON.stringify(id)},
  title: ${JSON.stringify(id)},
  machine: local({ terminal: ${terminal}, agent: fakePi }),${sections}
})
`,
  )
  await world.host.tick()
}

const conversationRecord = (world: World, id: string) => findSession(world, id)

const transcriptOf = async (world: World, id: string): Promise<any> =>
  expectOk(world, "sessions.transcript", { id })

/** The transcript's pull-read shows the settle whose text this is. */
const awaitSaid = (world: World, id: string, text: string): Promise<true> =>
  until(`the settle saying ${JSON.stringify(text)}`, async () =>
    JSON.stringify((await transcriptOf(world, id)).items).includes(text) ? true : undefined,
  )

if (process.env.TEND_ACCEPTANCE !== "1") {
  test.skip("acceptance suite: set TEND_ACCEPTANCE=1", () => {})
} else {
  afterEach(closeWorlds)

  describe("the conversation verbs on the wire", () => {
    test(
      "prompt, transcript, dialog round-trip, configure, agentInfo, abort, kill",
      async () => {
        const world = await openWorld()
        await installBareContext(world, "chats")
        const { id } = await world.conversations.spawnInto("chats", {
          displayName: "Wire conversation",
          program: fakeProgram,
        })

        /* prompt → the settle lands in the pull-read. */
        await expectOk(world, "sessions.prompt", { id, message: "hello wire" })
        await awaitSaid(world, id, "You said: hello wire")

        /* a dialog blocks; respond releases it. */
        await expectOk(world, "sessions.prompt", { id, message: "ask me now" })
        await until("the waiting status", async () =>
          (await transcriptOf(world, id)).status === "waiting"
            ? true
            : undefined,
        )
        const waiting = await transcriptOf(world, id)
        expect(waiting.pendingRequests.length).toBe(1)
        await expectOk(world, "sessions.respond", {
          id,
          requestId: waiting.pendingRequests[0].id,
          response: { confirmed: true },
        })
        await awaitSaid(world, id, "You said yes.")
        /* a malformed response is refused with the exact sentence. */
        const twoShapes = await rpc(world, "sessions.respond", {
          id,
          requestId: "whatever",
          response: { confirmed: true, cancelled: true },
        })
        expect(twoShapes.status).not.toBe(200)
        expect(JSON.stringify(twoShapes.body)).toContain("exactly one")

        /* configure: exactly one change (D2). */
        await expectOk(world, "sessions.configure", {
          id,
          thinkingLevel: "low",
        })
        const twoChanges = await rpc(world, "sessions.configure", {
          id,
          thinkingLevel: "low",
          compact: true,
        })
        expect(twoChanges.status).not.toBe(200)

        /* agentInfo: the palette answers. */
        const info = await expectOk(world, "sessions.agentInfo", { id })
        expect(JSON.stringify(info.commands)).toContain("session-name")

        /* abort ends a turn that would never settle. */
        await expectOk(world, "sessions.prompt", { id, message: "sleep" })
        await expectOk(world, "sessions.abort", { id })
        await until("the aborted settle", async () =>
          (await transcriptOf(world, id)).status === "idle" ? true : undefined,
        )

        /* kill: the record leaves the board through conversation custody. */
        await expectOk(world, "sessions.kill", { id })
        expect(conversationRecord(world, id)).toBeUndefined()
      },
      TEST_TIMEOUT_MS,
    )

    test(
      "a daemon restart rests the conversation; wire revive resumes it whole",
      async () => {
        const world = await openWorld()
        await installBareContext(world, "chats")
        const { id } = await world.conversations.spawnInto("chats", {
          displayName: "Restart survivor",
          program: fakeProgram,
          prompt: "remember the wire",
        })
        await awaitSaid(world, id, "You said: remember the wire")

        await world.restart()

        const resting = await transcriptOf(world, id)
        expect(resting.status).toBe("exited")
        expect(resting.held).toBe(false)
        expect(conversationRecord(world, id)?.alive).toBe(false)

        await expectOk(world, "sessions.revive", { id })
        const revived = await transcriptOf(world, id)
        expect(revived.held).toBe(true)
        expect(revived.epoch).toBe(2)
        expect(JSON.stringify(revived.items)).toContain(
          "You said: remember the wire",
        )

        /* Reviving the alive session again is a successful no-op. */
        await expectOk(world, "sessions.revive", { id })
      },
      TEST_TIMEOUT_MS,
    )

    test(
      "a context's own loop reads the conversation glance on its sessions",
      async () => {
        const world = await openWorld()
        await installBareContext(world, "glances", `
  loop: {
    every: "30s",
    async run(tend, ctx) {
      /* The stall probe's whole diet: the glance, straight off the props. */
      await tend.draw({ glances: ctx.sessions.map((session) => ({
        id: session.id,
        conversation: session.conversation ?? null,
      })) })
    },
  },`)
        const { id } = await world.conversations.spawnInto("glances", {
          displayName: "Glanced",
          program: fakeProgram,
          prompt: "hello glance",
        })
        await awaitSaid(world, id, "You said: hello glance")

        /* The record's summary lands on the coarse write behind the
           in-memory transcript, and the loop redraws on its own 30s
           cadence — so the settled glance is at most one turn away. */
        const glance = await until(
          "the settled glance",
          async () => {
          const drawn = region(world, "glances") as
            | {
                glances: {
                  id: string
                  conversation: Record<string, unknown> | null
                }[]
              }
            | null
          const found = drawn?.glances.find((entry) => entry.id === id)
          return found?.conversation?.status === "idle" &&
            (found.conversation.revision as number) > 0
            ? found.conversation
            : undefined
          },
          70_000,
        )
        expect(glance).toMatchObject({
          program: "fake-pi",
          status: "idle",
          epoch: 1,
          pendingRequests: 0,
        })
      },
      TEST_TIMEOUT_MS,
    )

    test(
      "the stream route greets, snapshots, and paints over the real socket",
      async () => {
        const world = await openWorld()
        await installBareContext(world, "chats")
        const { id } = await world.conversations.spawnInto("chats", {
          displayName: "Streamed",
          program: fakeProgram,
        })

        const missing = await fetch(
          `http://tend.local/v1/sessions/sess-nobody/conversation/stream`,
          { unix: world.socketPath },
        )
        expect(missing.status).toBe(404)

        const response = await fetch(
          `http://tend.local/v1/sessions/${id}/conversation/stream`,
          { unix: world.socketPath },
        )
        expect(response.status).toBe(200)
        expect(response.headers.get("content-type")).toBe(
          "application/x-ndjson",
        )
        const reader = response.body!.getReader()
        const decoder = new TextDecoder()
        let buffered = ""
        const lines: Record<string, unknown>[] = []
        const readUntil = async (
          predicate: (line: Record<string, unknown>) => boolean,
        ): Promise<Record<string, unknown>> => {
          const deadline = Date.now() + 8_000
          for (;;) {
            const already = lines.find(predicate)
            if (already !== undefined) return already
            if (Date.now() > deadline) {
              throw new Error(
                `stream timed out; saw ${JSON.stringify(lines.map((line) => line.type))}`,
              )
            }
            const { value, done } = await reader.read()
            if (done) throw new Error("the stream ended early")
            buffered += decoder.decode(value, { stream: true })
            let newline = buffered.indexOf("\n")
            while (newline !== -1) {
              lines.push(
                JSON.parse(buffered.slice(0, newline)) as Record<
                  string,
                  unknown
                >,
              )
              buffered = buffered.slice(newline + 1)
              newline = buffered.indexOf("\n")
            }
          }
        }

        const hello = await readUntil((line) => line.type === "hello")
        expect(hello.epoch).toBe(1)
        expect(typeof hello.buildId).toBe("string")
        await readUntil((line) => line.type === "snapshot")

        await expectOk(world, "sessions.prompt", { id, message: "paint me" })
        /* SOME paint arrives live; which lines exactly is the coalescing
           law's call — a lagging consumer legitimately sees progress
           replaced by whole snapshots. What must always land is the settle
           reconcile's authoritative snapshot. */
        await readUntil((line) => line.type === "progress")
        await readUntil(
          (line) =>
            line.type === "snapshot" &&
            JSON.stringify(line).includes("You said: paint me"),
        )
        await reader.cancel()
      },
      TEST_TIMEOUT_MS,
    )

    test(
      "the spawn union: launch and conversation coexist in one context (S6)",
      async () => {
        const world = await openWorld()
        await installBareContext(world, "chats")

        /* A conversation, spawned by declaration: the agent program comes
           from the context's machine, the prompt is the first word. */
        const conversation = await expectOk(world, "sessions.spawn", {
          contextId: "chats",
          displayName: "Declared conversation",
          conversation: { prompt: "hello union" },
        })
        await awaitSaid(world, conversation.id, "You said: hello union")
        const record = conversationRecord(world, conversation.id)
        expect(record?.run?.kind).toBe("conversation")
        expect(record?.terminal).toBe("fake-pi")

        /* A terminal launch in the same context, coexisting. */
        const terminal = await expectOk(world, "sessions.spawn", {
          contextId: "chats",
          displayName: "Plain shell",
          launch: { executable: "sh", args: ["-c", "sleep 5"] },
        })
        const terminalRecord = conversationRecord(world, terminal.id)
        expect(terminalRecord?.run).toBeUndefined()
        expect(terminalRecord?.alive).toBe(true)

        /* Exactly one of launch/conversation — both and neither refuse. */
        const both = await rpc(world, "sessions.spawn", {
          contextId: "chats",
          displayName: "Confused",
          launch: { executable: "sh" },
          conversation: {},
        })
        expect(both.status).toBe(400)
        expect(JSON.stringify(both.body)).toContain("exactly one")
        const neither = await rpc(world, "sessions.spawn", {
          contextId: "chats",
          displayName: "Empty-handed",
        })
        expect(neither.status).toBe(400)
      },
      TEST_TIMEOUT_MS,
    )

    test(
      "archive rests a running conversation; restore + revive resume it",
      async () => {
        const world = await openWorld()
        await installBareContext(world, "chats")
        const { id } = await world.conversations.spawnInto("chats", {
          displayName: "Shelved",
          program: fakeProgram,
          prompt: "remember the shelf",
        })
        await awaitSaid(world, id, "You said: remember the shelf")

        await expectOk(world, "sessions.archive", { id })
        expect(conversationRecord(world, id)).toBeUndefined()
        const archived = archivedSessions(world).find((session) => session.id === id)
        expect(archived?.alive).toBe(false)
        if (archived?.run?.kind !== "conversation") {
          throw new Error("the archived record lost its run")
        }

        await expectOk(world, "sessions.restore", { id })
        await expectOk(world, "sessions.revive", { id })
        const revived = await transcriptOf(world, id)
        expect(revived.held).toBe(true)
        expect(JSON.stringify(revived.items)).toContain(
          "You said: remember the shelf",
        )
      },
      TEST_TIMEOUT_MS,
    )

    test(
      "an existing pi session imports by copying its JSONL over an archived conversation's file",
      async () => {
        /* docs/import-pi-session.md, end to end: spawn promptless, archive
           (rest, keep the record), copy a pi v3 session over the daemon's
           chosen file, restore + revive, and the child continues the
           imported tree. The synthetic file wears pi's real line shapes —
           an id-less header, a model_change, then id/parentId messages. */
        const world = await openWorld()
        await installBareContext(world, "chats")
        const { id } = await world.conversations.spawnInto("chats", {
          displayName: "Imported",
          program: fakeProgram,
        })
        await until("the promptless conversation idling", async () =>
          (await transcriptOf(world, id)).status === "idle" ? true : undefined,
        )
        await expectOk(world, "sessions.archive", { id })
        const archived = archivedSessions(world).find((session) => session.id === id)
        if (archived?.run?.kind !== "conversation") {
          throw new Error("the archived record lost its run")
        }
        expect(archived.alive).toBe(false)
        const sessionFile = archived.run.sessionFile
        expect(dirname(sessionFile)).toBe(join(world.stateDirectory, "conversations"))
        expect(sessionFile.endsWith(`${id}.jsonl`)).toBe(true)

        const importedLeaf = "b2c3d4e5"
        const imported = [
          { type: "session", version: 3, id: "0f0f0f0f-0000-4000-8000-000000000000", timestamp: "2026-08-19T16:56:28.250Z", cwd: world.root },
          { type: "model_change", id: "a1a1a1a1", parentId: null, timestamp: "2026-08-19T16:56:29.028Z", provider: "openai-codex", modelId: "gpt-5.6-terra" },
          { type: "message", id: "a1b2c3d4", parentId: "a1a1a1a1", timestamp: "2026-08-19T16:56:29.035Z", message: { role: "user", content: [{ type: "text", text: "imported question about the shelf" }], timestamp: 1787158589032 } },
          { type: "message", id: importedLeaf, parentId: "a1b2c3d4", timestamp: "2026-08-19T16:56:30.794Z", message: { role: "assistant", content: [{ type: "text", text: "imported answer: the shelf holds three books" }], api: "openai-codex-responses", provider: "openai-codex", model: "gpt-5.6-terra", stopReason: "stop", timestamp: 1787158590794 } },
        ]
        await writeFile(sessionFile, `${imported.map((line) => JSON.stringify(line)).join("\n")}\n`, { mode: 0o600 })

        /* Restored but still resting: the transcript is read from the file (D5). */
        await expectOk(world, "sessions.restore", { id })
        const resting = await transcriptOf(world, id)
        expect(resting.held).toBe(false)
        const restingText = JSON.stringify(resting.items)
        expect(restingText).toContain("imported question about the shelf")
        expect(restingText).toContain("imported answer: the shelf holds three books")

        /* Revived: the child opened the imported file and reports it live. */
        await expectOk(world, "sessions.revive", { id })
        const revived = await transcriptOf(world, id)
        expect(revived.held).toBe(true)
        expect(JSON.stringify(revived.items)).toContain("imported answer: the shelf holds three books")

        /* A follow-up prompt chains off the imported leaf. */
        await expectOk(world, "sessions.prompt", { id, message: "continue after the import" })
        await awaitSaid(world, id, "You said: continue after the import")
        const entries = (await readFile(sessionFile, "utf8"))
          .split("\n")
          .filter((line) => line.trim() !== "")
          .map((line) => JSON.parse(line) as { id?: string; parentId?: string | null; type: string; message?: { role: string; content: unknown } })
        expect(entries.slice(0, imported.length)).toEqual(imported)
        const followUp = entries.find(
          (entry) => entry.type === "message" && entry.message?.role === "user" && JSON.stringify(entry.message.content).includes("continue after the import"),
        )
        expect(followUp?.parentId).toBe(importedLeaf)
        const after = await transcriptOf(world, id)
        expect(JSON.stringify(after.items)).toContain("imported question about the shelf")
      },
      TEST_TIMEOUT_MS,
    )

    test(
      "the agent credential gets none of the conversation verbs",
      async () => {
        const world = await openWorld()
        await installBareContext(world, "chats")
        const { id } = await world.conversations.spawnInto("chats", {
          displayName: "Walled",
          program: fakeProgram,
        })
        const token = conversationRecord(world, id)!.token

        for (const [name, input] of [
          ["sessions.prompt", { id, message: "hi" }],
          ["sessions.abort", { id }],
          [
            "sessions.respond",
            { id, requestId: "r", response: { confirmed: true } },
          ],
          ["sessions.configure", { id, compact: true }],
          ["sessions.transcript", { id }],
          ["sessions.agentInfo", { id }],
        ] as const) {
          const answer = await rpc(
            world,
            name,
            input as Record<string, unknown>,
            token,
          )
          expect(`${name}:${answer.status}`).toBe(`${name}:400`)
          expect(JSON.stringify(answer.body)).toContain("credential")
        }
      },
      TEST_TIMEOUT_MS,
    )
  })
}
