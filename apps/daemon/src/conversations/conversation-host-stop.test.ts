import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test"
import { join } from "node:path"
import { claudeCode, codex, opencode } from "../../../../packages/tend/src/agents"
import { PERSON, STOP_GRACE_MS, spokenByStation, type AgentProgramSpawn, type ConversationHost } from "./conversation-host"
import { manualTimers } from "./test-support/manual-timers"
import { until } from "./test-support/waits"
import {
  cleanUpConversationWorlds,
  controlledPiChild,
  fakeProgram,
  fixtureDirectory,
  piProgram,
  runOf,
  said,
  TEST_ENVIRONMENT,
  temporary,
  world,
} from "./test-support/conversation-host-world"

afterEach(cleanUpConversationWorlds)

const fake = (name: string): string => new URL(`../../../../tests/acceptance/agents/${name}`, import.meta.url).pathname

const PROGRAMS: readonly { readonly name: string; readonly program: (directory: string, flags: readonly string[]) => AgentProgramSpawn }[] = [
  { name: "Pi", program: (_directory, flags) => piProgram("fake-pi", ...flags) },
  { name: "Claude Code", program: (_directory, flags) => claudeCode({ executable: fake("fake-claude"), args: [...flags] }) },
  { name: "Codex", program: (_directory, flags) => codex({ executable: fake("fake-codex"), args: [...flags] }) },
  { name: "OpenCode", program: (directory, flags) => opencode({ executable: fake("fake-opencode"), args: ["--home", join(directory, "fake-opencode"), ...flags] }) },
]

const prior = { claude: TEST_ENVIRONMENT.CLAUDE_CONFIG_DIR, codex: TEST_ENVIRONMENT.CODEX_HOME }
beforeAll(() => {
  TEST_ENVIRONMENT.CLAUDE_CONFIG_DIR = temporary.createSync("tend-stop-claude-")
  TEST_ENVIRONMENT.CODEX_HOME = fixtureDirectory("tend-stop-codex-")
})
afterAll(() => {
  if (prior.claude === undefined) delete TEST_ENVIRONMENT.CLAUDE_CONFIG_DIR
  else TEST_ENVIRONMENT.CLAUDE_CONFIG_DIR = prior.claude
  if (prior.codex === undefined) delete TEST_ENVIRONMENT.CODEX_HOME
  else TEST_ENVIRONMENT.CODEX_HOME = prior.codex
})

const statusOf = (host: ConversationHost, id: string) => host.transcript(id)?.status

const running = async (host: ConversationHost, program: AgentProgramSpawn): Promise<string> => {
  const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Stopped", program, prompt: { message: "sleep", voice: PERSON } })
  await until(() => statusOf(host, id) === "running" ? true : undefined, "the running turn")
  return id
}

const stopped = async (host: ConversationHost, id: string): Promise<void> => {
  await host.abort(id, "person")
  await until(() => statusOf(host, id) === "idle" ? true : undefined, "the stopped turn")
}

describe.each([...PROGRAMS])("a person's stop wins over everything in flight: $name", ({ program }) => {
  test("a tool result that resolves after the stop starts no new turn, and the session ends idle and stopped", async () => {
    const { host, writer, directory } = await world()
    const id = await running(host, program(directory, ["--resumes-after-stop"]))
    await host.abort(id, "person")
    await until(() => said(host, id).includes("a tool result came back") ? true : undefined, "the late tool result")
    await until(() => statusOf(host, id) === "idle" && runOf(writer, id).summary.status === "idle" ? true : undefined, "the session stopped again")
    expect(runOf(writer, id).summary.turnEnd).toEqual({ kind: "interrupted", by: "person" })
  })

  test("a steer and a queued mail sent after the stop wait for the person's next message, then go after it in order", async () => {
    const { host, directory } = await world()
    const id = await running(host, program(directory, []))
    await stopped(host, id)
    const steer = host.deliverMail(id, "a station steer", "steer", "now")
    const mail = host.deliverMail(id, "a queued mail", "queue", "now")
    await Promise.all([steer, mail])
    await host.prompt(id, { delivery: "queue", message: "station words", recall: null }, spokenByStation("workers"))
    expect(said(host, id)).not.toContain("a station steer")
    expect(said(host, id)).not.toContain("a queued mail")
    expect(said(host, id)).not.toContain("station words")
    expect(host.transcript(id)?.queue.map(queued => queued.message)).toEqual(["a station steer", "a queued mail", "station words"])
    expect(statusOf(host, id)).toBe("idle")
    await host.prompt(id, { delivery: "queue", message: "brian's words", recall: null }, PERSON)
    await until(() => said(host, id).includes("You said: brian's words") && said(host, id).includes("a queued mail") && statusOf(host, id) === "idle" ? true : undefined, "the held deliveries")
    const transcript = said(host, id)
    const brian = transcript.indexOf("You said: brian's words")
    expect(transcript.indexOf("a station steer")).toBeGreaterThan(brian)
    expect(transcript.indexOf("a queued mail")).toBeGreaterThan(transcript.indexOf("a station steer"))
  })

  test("a program that ignores the stop is sent it again after the grace, then hard-stopped after another, and reads stopped", async () => {
    const clock = manualTimers({ startsAt: 0 })
    const { host, writer, directory } = await world({ hostTimers: clock.timers, hostClock: clock })
    const id = await running(host, program(directory, ["--ignores-stop"]))
    await host.abort(id, "person")
    await until(() => runOf(writer, id).summary.status === "stopping" ? true : undefined, "the stop recorded")
    await clock.whenPending(pending => pending.includes(STOP_GRACE_MS))
    await clock.advance(STOP_GRACE_MS)
    expect(statusOf(host, id)).toBe("running")
    await clock.whenPending(pending => pending.includes(STOP_GRACE_MS))
    await clock.advance(STOP_GRACE_MS)
    await until(() => runOf(writer, id).summary.status === "exited" ? true : undefined, "the hard stop")
    expect(runOf(writer, id).summary.turnEnd).toEqual({ kind: "interrupted", by: "person" })
  })

  test("Continue after a stop releases the held deliveries after the continued turn", async () => {
    const { host, directory } = await world()
    const id = await running(host, program(directory, []))
    await stopped(host, id)
    await until(() => host.transcript(id)?.program.settings.some(setting => setting.id === "continue") ? true : undefined, "Continue")
    await host.deliverMail(id, "a queued mail", "queue", "now")
    expect(said(host, id)).not.toContain("a queued mail")
    await host.configure(id, { setting: "continue", value: null })
    await until(() => said(host, id).includes("a queued mail") && statusOf(host, id) === "idle" ? true : undefined, "the held mail after Continue")
  })
})

test("a wake the program starts on its own after the stop is stopped again: nothing runs until the person sends", async () => {
  const child = controlledPiChild()
  const { host, writer } = await world({ spawnProcess: () => child.process as never })
  const { id } = await host.spawnInto("workers", { keepAlive: false, by: "person", displayName: "Woken", program: fakeProgram })
  child.speak({ type: "agent_start" })
  await until(() => statusOf(host, id) === "running" ? true : undefined, "the running turn")
  await host.abort(id, "person")
  child.speak({ type: "agent_settled" })
  await until(() => statusOf(host, id) === "idle" ? true : undefined, "the stopped turn")
  const aborts = () => child.written.filter(frame => frame.type === "abort").length
  expect(aborts()).toBe(1)
  child.speak({ type: "agent_start" })
  await until(() => aborts() === 2 ? true : undefined, "the second stop")
  await until(() => runOf(writer, id).summary.status === "stopping" ? true : undefined, "the second stop recorded")
  child.speak({ type: "agent_settled" })
  await until(() => statusOf(host, id) === "idle" && runOf(writer, id).summary.status === "idle" ? true : undefined, "stopped again")
  expect(runOf(writer, id).summary.turnEnd).toEqual({ kind: "interrupted", by: "person" })
  await host.prompt(id, { delivery: "queue", message: "go on", recall: null }, PERSON)
  child.speak({ type: "agent_start" })
  await until(() => statusOf(host, id) === "running" ? true : undefined, "the person's turn")
  expect(aborts()).toBe(2)
})

test("the person's own message queued before the stop is their next send: it goes when the stopped turn ends, and mail waits behind it", async () => {
  const { host } = await world()
  const id = await running(host, piProgram("fake-pi"))
  await host.prompt(id, { delivery: "queue", message: "queued before the stop", recall: null }, PERSON)
  await host.abort(id, "person")
  await host.deliverMail(id, "a waiting mail", "queue", "now")
  await until(() => said(host, id).includes("You said: queued before the stop") && said(host, id).includes("a waiting mail") && statusOf(host, id) === "idle" ? true : undefined, "the person's message, then the mail")
  expect(said(host, id).indexOf("a waiting mail")).toBeGreaterThan(said(host, id).indexOf("You said: queued before the stop"))
})

test("a station's stop latches nothing: its own steer after the stop is delivered at once", async () => {
  const { host } = await world()
  const id = await running(host, fakeProgram)
  await host.abort(id, "tend")
  await until(() => statusOf(host, id) === "idle" ? true : undefined, "the stopped turn")
  await host.deliverMail(id, "the checker's verdict", "steer", "now")
  await until(() => said(host, id).includes("You said: the checker's verdict") ? true : undefined, "the verdict")
})
