/**
 * The conversation verbs over the real wire (chat-surface S3+S4): a fake-pi
 * child under daemon custody, spoken to through `/v1/rpc/sessions.*` as the
 * user, walled off from the agent credential, resting across a daemon
 * restart and resuming whole on revive.
 */

import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, writeFile, cp } from "node:fs/promises"
import { dirname, join } from "node:path"

import type { AgentProgramSpawn } from "../src/conversation/conversation-host"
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

/** A context with no source tree behind it — just a place to spawn into. */
const installBareContext = async (world: World, id: string): Promise<void> => {
  const directory = join(world.contextsRoot, id)
  await mkdir(directory, { recursive: true })
  await cp(join(HERE, "terminal.ts"), join(directory, "terminal.ts"))
  await writeFile(
    join(directory, "tend.context.ts"),
    `import { defineContext, local } from "tend"
import { acceptanceTerminal } from "./terminal"

export default defineContext({
  id: ${JSON.stringify(id)},
  title: ${JSON.stringify(id)},
  machine: local({ terminal: acceptanceTerminal() }),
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
