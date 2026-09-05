/**
 * The conversation verbs over the real wire (chat-surface S3+S4): a fake-pi
 * child under daemon custody, spoken to through `/v1/rpc/sessions.*` as the
 * user, walled off from the agent credential, resting across a daemon
 * restart and resuming whole on revive.
 */

import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, writeFile, cp } from "node:fs/promises"
import { dirname, join } from "node:path"

import type { AgentProgramSpawn } from "../../apps/daemon/src/conversations/conversation-host"
import {
  TEST_TIMEOUT_MS,
  closeWorlds,
  expectOk,
  openWorld,
  rpc,
  until,
  type World,
} from "./world"

const HERE = dirname(Bun.fileURLToPath(import.meta.url))
const FAKE_PI = join(HERE, "agents", "fake-pi.ts")

const fakeProgram: AgentProgramSpawn = {
  id: "fake-pi",
  command: ({ sessionFile }) => ({
    executable: "bun",
    args: [FAKE_PI, "--mode", "rpc", "--session", sessionFile],
  }),
}

/** A context with no source tree behind it — a place to spawn into, its
 *  machine declaring both halves: the acceptance terminal and the fake
 *  agent program (chat-surface S6). */
const installBareContext = async (world: World, id: string): Promise<void> => {
  const directory = join(world.contextsRoot, id)
  await mkdir(directory, { recursive: true })
  await cp(join(HERE, "terminal.ts"), join(directory, "terminal.ts"))
  await writeFile(
    join(directory, "tend.context.ts"),
    `import { defineContext, local, type AgentProgram } from "tend"
import { acceptanceTerminal } from "./terminal"

const fakePi: AgentProgram = {
  id: "fake-pi",
  command: ({ sessionFile }: { sessionFile: string }) => ({
    executable: "bun",
    args: [${JSON.stringify(FAKE_PI)}, "--mode", "rpc", "--session", sessionFile],
  }),
}

export default defineContext({
  id: ${JSON.stringify(id)},
  title: ${JSON.stringify(id)},
  machine: local({ terminal: acceptanceTerminal(), agent: fakePi }),
})
`,
  )
  await world.host.tick()
}

const conversationRecord = (world: World, id: string) =>
  world.writer
    .current()
    .contexts.flatMap((context) => context.sessions)
    .find((session) => session.id === id)

const transcriptOf = async (world: World, id: string): Promise<any> =>
  expectOk(world, "sessions.transcript", { id })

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
        await until("the first settle", async () =>
          JSON.stringify((await transcriptOf(world, id)).items).includes(
            "You said: hello wire",
          )
            ? true
            : undefined,
        )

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
        await until("the answered settle", async () =>
          JSON.stringify((await transcriptOf(world, id)).items).includes(
            "You said yes.",
          )
            ? true
            : undefined,
        )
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
        await until("the pre-restart settle", async () =>
          JSON.stringify((await transcriptOf(world, id)).items).includes(
            "You said: remember the wire",
          )
            ? true
            : undefined,
        )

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
        const directory = join(world.contextsRoot, "glances")
        await mkdir(directory, { recursive: true })
        await cp(join(HERE, "terminal.ts"), join(directory, "terminal.ts"))
        await writeFile(
          join(directory, "tend.context.ts"),
          `import { defineContext, local, type AgentProgram } from "tend"
import { acceptanceTerminal } from "./terminal"

const fakePi: AgentProgram = {
  id: "fake-pi",
  command: ({ sessionFile }: { sessionFile: string }) => ({
    executable: "bun",
    args: [${JSON.stringify(FAKE_PI)}, "--mode", "rpc", "--session", sessionFile],
  }),
}

export default defineContext({
  id: "glances",
  title: "Glances",
  machine: local({ terminal: acceptanceTerminal(), agent: fakePi }),
  loop: {
    every: "30s",
    async run(tend, ctx) {
      /* The stall probe's whole diet: the glance, straight off the props. */
      await tend.draw({ glances: ctx.sessions.map((session) => ({
        id: session.id,
        conversation: session.conversation ?? null,
      })) })
    },
  },
})
`,
        )
        await world.host.tick()
        const { id } = await world.conversations.spawnInto("glances", {
          displayName: "Glanced",
          program: fakeProgram,
          prompt: "hello glance",
        })
        await until("the settle", async () =>
          JSON.stringify((await transcriptOf(world, id)).items).includes(
            "You said: hello glance",
          )
            ? true
            : undefined,
        )

        /* The record's summary lands on the coarse write behind the
           in-memory transcript, and the loop redraws on its own 30s
           cadence — so the settled glance is at most one turn away. */
        const glance = await until(
          "the settled glance",
          async () => {
          const drawn = world.writer
            .current()
            .contexts.find((context) => context.id === "glances")?.draw as
            | {
                glances: {
                  id: string
                  conversation: Record<string, unknown> | null
                }[]
              }
            | undefined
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
        await until("the spawned settle", async () =>
          JSON.stringify(
            (await transcriptOf(world, conversation.id)).items,
          ).includes("You said: hello union")
            ? true
            : undefined,
        )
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
        await until("the settle", async () =>
          JSON.stringify((await transcriptOf(world, id)).items).includes(
            "You said: remember the shelf",
          )
            ? true
            : undefined,
        )

        await expectOk(world, "sessions.archive", { id })
        expect(conversationRecord(world, id)).toBeUndefined()
        const archived = world.writer
          .current()
          .archived.find((entry) => entry.session.id === id)
        expect(archived?.session.alive).toBe(false)
        if (archived?.session.run?.kind !== "conversation") {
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
