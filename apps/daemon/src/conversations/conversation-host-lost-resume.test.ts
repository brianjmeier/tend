import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test"
import { chmod, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { claudeCode } from "../../../../packages/tend/src/agents"
import { PERSON, type ConversationHost } from "./conversation-host"
import { until } from "./test-support/waits"
import {
  carriedText,
  cleanUpConversationWorlds,
  recordOf,
  runOf,
  said,
  TEST_ENVIRONMENT,
  temporary,
  world,
} from "./test-support/conversation-host-world"
import type { StateWriter } from "../state/state-writer"

afterEach(cleanUpConversationWorlds)

const FAKE_CLAUDE = new URL("../../../../tests/acceptance/agents/fake-claude", import.meta.url).pathname
const program = claudeCode({ executable: FAKE_CLAUDE })
const forgetful = claudeCode({ executable: FAKE_CLAUDE, args: ["--forgets-conversations"] })
const REOPEN_NOTE = "Claude Code couldn't reopen its earlier conversation; it continues from the history file."

const prior = TEST_ENVIRONMENT.CLAUDE_CONFIG_DIR
beforeAll(() => { TEST_ENVIRONMENT.CLAUDE_CONFIG_DIR = temporary.createSync("tend-lost-resume-claude-") })
afterAll(() => {
  if (prior === undefined) delete TEST_ENVIRONMENT.CLAUDE_CONFIG_DIR
  else TEST_ENVIRONMENT.CLAUDE_CONFIG_DIR = prior
})

const settled = (host: ConversationHost, writer: StateWriter, id: string, text: string) =>
  until(() => {
    const summary = runOf(writer, id).summary
    return said(host, id).includes(text) && summary.status === "idle" && summary.revision === host.transcript(id)?.revision ? true : undefined
  }, `the settle saying ${JSON.stringify(text)}`)

const restedConversation = async (host: ConversationHost, writer: StateWriter): Promise<string> => {
  const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Moved", program, prompt: { message: "remember the plan", voice: PERSON } })
  await settled(host, writer, id, "You said: remember the plan")
  await host.rest(id, "person")
  return id
}

describe("a Claude Code conversation its program can no longer reopen", () => {
  test("starts once as a fresh conversation carrying its history, and says so in the conversation", async () => {
    const told: string[] = []
    const { host, writer } = await world({ startFailed: async (notice) => { told.push(notice.sessionId) } })
    const id = await restedConversation(host, writer)
    const lost = (runOf(writer, id).resume as { sessionId: string }).sessionId

    await host.revive(id, { by: "automatic", then: "continue", program: forgetful })

    expect(recordOf(writer, id)!.alive).toBe(true)
    expect(said(host, id)).toContain(REOPEN_NOTE)
    expect(await carriedText(writer, id)).toContain("remember the plan")
    await host.prompt(id, { delivery: "queue", recall: null, message: "carry on" }, PERSON)
    await until(() => runOf(writer, id).summary.status === "idle" && (runOf(writer, id).resume as { sessionId: string } | undefined)?.sessionId !== undefined ? true : undefined, "the fresh conversation's answer")
    expect((runOf(writer, id).resume as { sessionId: string }).sessionId).not.toBe(lost)
    expect(said(host, id)).toContain("carry on")
    expect(told).toEqual([])
  })
})

describe("a conversation that fails to start the same way twice", () => {
  test("stops trying on its own, rests failed with the reason, and tells the person once", async () => {
    const told: { sessionId: string; reason: string }[] = []
    const { host, writer, directory } = await world({ startFailed: async (notice) => { told.push(notice) } })
    const id = await restedConversation(host, writer)
    const launches = join(directory, "broken-launches")
    const broken = join(directory, "broken-claude")
    await writeFile(broken, `#!/bin/sh\necho launched >> "${launches}"\necho "claude: the install is broken" >&2\nexit 1\n`)
    await chmod(broken, 0o755)
    const brokenProgram = claudeCode({ executable: broken })

    for (let attempt = 0; attempt < 4; attempt += 1) {
      await expect(host.revive(id, { by: "automatic", then: "continue", program: brokenProgram })).rejects.toThrow(/the install is broken/)
    }

    expect((await readFile(launches, "utf8")).trim().split("\n")).toHaveLength(2)
    expect(recordOf(writer, id)!.alive).toBe(false)
    const rest = runOf(writer, id).rest
    expect(rest.kind).toBe("failed-start")
    expect(told).toHaveLength(1)
    expect(told[0]!.sessionId).toBe(id)
    expect(told[0]!.reason).toContain("the install is broken")

    await expect(host.revive(id, { by: "person", then: "continue", program: brokenProgram })).rejects.toThrow(/the install is broken/)
    expect((await readFile(launches, "utf8")).trim().split("\n")).toHaveLength(3)
    expect(told).toHaveLength(1)

    await host.restart(id, program, "person")
    expect(recordOf(writer, id)!.alive).toBe(true)
    await host.rest(id, "person")
    await host.revive(id, { by: "automatic", then: "continue", program })
    expect(recordOf(writer, id)!.alive).toBe(true)
  })

  test("a lost conversation whose fresh start fails too is not reopened again on every delivery", async () => {
    const told: string[] = []
    const { host, writer } = await world({ startFailed: async (notice) => { told.push(notice.reason) } })
    const id = await restedConversation(host, writer)
    const unstartable = claudeCode({ executable: FAKE_CLAUDE, args: ["--forgets-conversations", "--refuses-fresh-starts"] })

    for (let attempt = 0; attempt < 4; attempt += 1) {
      await expect(host.revive(id, { by: "automatic", then: "continue", program: unstartable })).rejects.toThrow()
    }

    expect(recordOf(writer, id)!.alive).toBe(false)
    expect(told).toHaveLength(1)
  })
})
