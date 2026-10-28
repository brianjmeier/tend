import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test"
import { join } from "node:path"
import { claudeCode, codex, opencode } from "../../../../packages/tend/src/agents"
import type { AgentProgram } from "../../../../packages/tend/src/index"
import { fakeAgent } from "../../../../packages/tend/src/testing"
import { PERSON, type ConversationHost } from "./conversation-host"
import { until } from "./test-support/waits"
import {
  TEST_ENVIRONMENT,
  cleanUpConversationWorlds,
  fakeProgram,
  fixtureDirectory,
  said,
  settledTurn,
  spawnSettled,
  world,
} from "./test-support/conversation-host-world"

afterEach(cleanUpConversationWorlds)

const agent = (name: string): string => new URL(`../../../../tests/acceptance/agents/${name}`, import.meta.url).pathname

const priorEnvironment = { CLAUDE_CONFIG_DIR: TEST_ENVIRONMENT.CLAUDE_CONFIG_DIR, CODEX_HOME: TEST_ENVIRONMENT.CODEX_HOME }
beforeAll(() => {
  TEST_ENVIRONMENT.CLAUDE_CONFIG_DIR = fixtureDirectory("tend-recall-claude-")
  TEST_ENVIRONMENT.CODEX_HOME = fixtureDirectory("tend-recall-codex-")
})
afterAll(() => {
  for (const [key, value] of Object.entries(priorEnvironment)) {
    if (value === undefined) delete TEST_ENVIRONMENT[key]
    else TEST_ENVIRONMENT[key] = value
  }
})

const programs: Readonly<Record<string, (directory: string) => AgentProgram>> = {
  "Pi": () => fakeProgram,
  "Claude Code": () => claudeCode({ executable: agent("fake-claude") }),
  "Codex": () => codex({ executable: agent("fake-codex") }),
  "OpenCode": directory => opencode({ executable: agent("fake-opencode"), args: ["--home", join(directory, "fake-opencode")] }),
  "a fake agent": () => ({ ...fakeAgent({ executable: process.execPath }), id: "fake-agent-recall" }),
}

const running = (host: ConversationHost, id: string) =>
  until(() => host.transcript(id)?.status === "running" ? true : undefined, "the turn to run")

const idle = (host: ConversationHost, id: string) =>
  until(() => host.transcript(id)?.status === "idle" ? true : undefined, "the turn to end")

const drafted = (host: ConversationHost, id: string, words: string) =>
  until(() => host.transcript(id)?.draft === words ? true : undefined, `the draft to read "${words}"`)

const firstToken = (host: ConversationHost, id: string): Promise<void> => new Promise(resolve => {
  const stop = host.subscribe(id, line => {
    if (line.type !== "progress" || line.event.kind !== "delta" || line.event.delta.op !== "open" || line.event.delta.body.kind !== "text") return
    stop()
    resolve()
  })
})

const opened = async (name: string) => {
  const { host, writer, directory } = await world()
  const program = programs[name]!(directory)
  const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "Recall", program }, "first")
  return { host, writer, program, id }
}

describe.each(Object.keys(programs))("recalling on %s", name => {
  test("a delivered message the model only thought about: the stop answers at once, then the message leaves the history and comes back in the draft", async () => {
    const { host, writer, program, id } = await opened(name)
    await host.prompt(id, { delivery: "queue", message: "too early ponder", recall: "too early ponder" }, PERSON)
    await running(host, id)
    expect(await host.recall(id, "person", program)).toEqual({ stopping: true, withdrawn: [] })
    await drafted(host, id, "too early ponder")
    await idle(host, id)
    await settledTurn(host, writer, id, () => host.prompt(id, { delivery: "queue", message: "the right words", recall: null }, PERSON), "the right words")
    expect(said(host, id)).not.toContain("too early")
  })

  test("after the first text token, recall is a normal stop and the message stays", async () => {
    const { host, program, id } = await opened(name)
    const token = firstToken(host, id)
    await host.prompt(id, { delivery: "queue", message: "answer mumble", recall: "answer mumble" }, PERSON)
    await token
    expect(await host.recall(id, "person", program)).toEqual({ stopping: true, withdrawn: [] })
    await idle(host, id)
    await until(() => said(host, id).includes("answer mumble") ? true : undefined, "the stopped message to stay")
    expect(host.transcript(id)?.draft).toBe("")
  })

  test("a message held behind a thinking turn comes back with it, and neither is delivered", async () => {
    const { host, program, id } = await opened(name)
    await host.prompt(id, { delivery: "queue", message: "think ponder", recall: "think ponder" }, PERSON)
    await running(host, id)
    await host.prompt(id, { delivery: "queue", message: "and then this", recall: "and then this" }, PERSON)
    const answer = await host.recall(id, "person", program)
    const back = () => [...answer.withdrawn.map(each => each.recall ?? each.message), host.transcript(id)?.draft ?? ""].filter(part => part !== "")
    await until(() => [...back()].sort().join(" | ") === "and then this | think ponder" ? true : undefined, "both messages back")
    await idle(host, id)
    expect(said(host, id)).not.toContain("and then this")
    expect(said(host, id)).not.toContain("think ponder")
  })

  test("mail held behind a recalled turn stays held after the message comes back, until the person sends", async () => {
    const { host, program, id } = await opened(name)
    await host.prompt(id, { delivery: "queue", message: "too early ponder", recall: "too early ponder" }, PERSON)
    await running(host, id)
    await host.deliverMail(id, "a waiting mail", "queue", "now")
    expect(await host.recall(id, "person", program)).toEqual({ stopping: true, withdrawn: [] })
    await drafted(host, id, "too early ponder")
    await idle(host, id)
    expect(said(host, id)).not.toContain("a waiting mail")
    expect(host.transcript(id)?.queue.map(queued => queued.message)).toEqual(["a waiting mail"])
    await host.prompt(id, { delivery: "queue", message: "the right words", recall: null }, PERSON)
    await until(() => said(host, id).includes("a waiting mail") && host.transcript(id)?.status === "idle" ? true : undefined, "the held mail after the person's words")
    expect(said(host, id).indexOf("a waiting mail")).toBeGreaterThan(said(host, id).indexOf("the right words"))
  })
})

test("recall on an idle conversation takes nothing back", async () => {
  const { host, program, id } = await opened("Pi")
  expect(await host.recall(id, "person", program)).toEqual({ stopping: false, withdrawn: [] })
  expect(said(host, id)).toContain("first")
})
