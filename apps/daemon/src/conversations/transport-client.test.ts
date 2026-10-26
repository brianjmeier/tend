import { testIds } from "../test-support/ids"
import { testClock, type TestClock } from "../../../../packages/protocol/src/test-clock"
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import type { ChildTransport, ConversationEvent } from "../../../../packages/tend/src/index"
import { codexTransport } from "../../../../packages/tend/src/agents"
import { fakeAgent, fakeAgentTransport } from "../../../../packages/tend/src/testing"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { ReplayRefusal } from "./fanout"
import { MEMO_WEIGH_EVERY_FRAMES, ProgramRefusal, spawnTransport, type TransportClient } from "./transport-client"
import { manualTimers } from "./test-support/manual-timers"
import { collector } from "./test-support/waits"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

let defaultClock: TestClock
let runtime: DaemonRuntime
beforeEach(() => { runtime = createDaemonRuntime(); defaultClock = testClock({ startsAt: 0 }) })

const directories: string[] = []
const clients: TransportClient[] = []
afterEach(async () => {
  for (const client of clients.splice(0)) await client.close()
  await runtime.dispose()
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

const launchOf = (...args: string[]) => {
  const directory = temporary.createSync("tend-transport-")
  directories.push(directory)
  const program = fakeAgent({ executable: process.execPath, args })
  const script = join(directory, "prepared-fake-agent.mjs")
  writeFileSync(script, program.files!["fake-agent.mjs"]!)
  return { directory, program, spawn: program.command({ newId: testIds(0), stateDir: directory, files: { "fake-agent.mjs": script } }) }
}

const spawnFake = async (args: string[] = [], options: Partial<Parameters<typeof spawnTransport>[1]> = {}) => {
  const launch = launchOf(...args)
  const client = await spawnTransport(launch.spawn, { timers: defaultClock.timers, now: defaultClock.now, scope: runtime.scope("services"), transport: launch.program.transport!, ...options })
  clients.push(client)
  return { ...launch, client }
}

const eventCollector = (client: TransportClient) => {
  const events = collector<ConversationEvent>(listener => client.events(listener), "event")
  return { ...events, kinds: () => events.seen.map(event => event.kind) }
}
const settledAfter = (events: ReturnType<typeof eventCollector>, from: number) =>
  events.next(event => event.kind === "settled" && events.seen.indexOf(event) >= from)

describe("the transport driver against the fake agent", () => {
  test("spawn probes the declared reads; the description answers before the acknowledgement and replays with the resume cursor; strangers are dropped", async () => {
    const { client, directory } = await spawnFake()
    const events = eventCollector(client)
    expect(events.kinds()).toEqual(["resume", "status", "described"])
    expect(events.seen[0]).toEqual({ kind: "resume", resume: { session: join(directory, "fake-agent.jsonl") } })
    expect(events.seen[2]).toMatchObject({ kind: "described", commandId: "tend-cmd-1", program: { label: "fake agent" } })
    const described = events.seen[2] as Extract<ConversationEvent, { kind: "described" }>
    expect(described.program.settings?.map(setting => setting.id)).toEqual(["model", "permissionMode", "compact", "fork"])
  })

  test("one prompt end-to-end: accepted, the run pill, the paint, both items, settled", async () => {
    const { client } = await spawnFake()
    const events = eventCollector(client)
    const from = events.seen.length
    expect(await client.send({ kind: "prompt", delivery: "start", message: "hello there" })).toEqual({ kind: "accepted" })
    await settledAfter(events, from)
    await events.next(event => event.kind === "status" && event.status === "idle" && events.seen.indexOf(event) > from)
    expect(events.seen.slice(from)).toEqual([
      { kind: "status", status: "running" },
      { kind: "statusLine", text: "thinking" },
      { kind: "item", item: { role: "user", parts: [{ kind: "text", text: "hello there" }] }, cursor: "1" },
      { kind: "delta", delta: { part: 0, op: "open", body: { kind: "thinking", text: "" } } },
      { kind: "delta", delta: { part: 0, op: "append", text: "hm" } },
      { kind: "delta", delta: { part: 0, op: "close" } },
      { kind: "delta", delta: { part: 1, op: "open", body: { kind: "text", text: "" } } },
      { kind: "delta", delta: { part: 1, op: "append", text: "You said: " } },
      { kind: "delta", delta: { part: 1, op: "append", text: "hello there" } },
      { kind: "delta", delta: { part: 1, op: "close" } },
      { kind: "item", item: { role: "agent", parts: [{ kind: "thinking", text: "hm" }, { kind: "text", text: "You said: hello there" }] }, cursor: "2" },
      { kind: "statusLine", text: null },
      { kind: "settled", cursor: "2" },
      { kind: "status", status: "idle" },
    ])
    expect(events.seen.some(event => event.kind === "delta" && event.delta.part === 7)).toBe(false)
  })

  test("a question is a request event; the answer carries the ask's own detail back and closes it as answered", async () => {
    const { client } = await spawnFake()
    const events = eventCollector(client)
    await client.send({ kind: "prompt", delivery: "start", message: "ask me please" })
    const request = await events.next(event => event.kind === "request") as Extract<ConversationEvent, { kind: "request" }>
    expect(request.ask).toMatchObject({ requestId: "q1", kind: "permission", title: "May I?", message: "ask me please", lean: "permit", detail: { text: "ask me please" } })
    expect(request.ask.options?.map(option => option.value)).toEqual(["refuse", "permit", "permit-always"])
    expect(await client.send({ kind: "respond", requestId: "nope", answer: { kind: "choice", value: "permit" } }))
      .toEqual({ kind: "refused", message: 'No question "nope" is pending.', untaken: true })
    const from = events.seen.length
    expect(await client.send({ kind: "respond", requestId: request.ask.requestId, answer: { kind: "choice", value: "permit" }, detail: request.ask.detail }))
      .toEqual({ kind: "accepted" })
    await settledAfter(events, from)
    expect(events.seen.slice(from, from + 2)).toEqual([
      { kind: "answered", requestId: "q1" },
      { kind: "item", item: { role: "agent", parts: [{ kind: "text", text: "You chose: permit about ask me please" }] }, cursor: "2" },
    ])
  })

  test("the closed answer shapes each reach the program: the user's own words, and a cancellation", async () => {
    const { client } = await spawnFake()
    const events = eventCollector(client)
    await client.send({ kind: "prompt", delivery: "start", message: "ask me one" })
    const first = await events.next(event => event.kind === "request") as Extract<ConversationEvent, { kind: "request" }>
    let from = events.seen.length
    await client.send({ kind: "respond", requestId: first.ask.requestId, answer: { kind: "text", text: "my own words" } })
    await settledAfter(events, from)
    expect(events.seen.slice(from)).toContainEqual({ kind: "item", item: { role: "agent", parts: [{ kind: "text", text: "You wrote: my own words" }] }, cursor: "2" })
    await client.send({ kind: "prompt", delivery: "start", message: "ask me two" })
    const second = await events.next(event => event.kind === "request" && event.ask.requestId !== first.ask.requestId) as Extract<ConversationEvent, { kind: "request" }>
    from = events.seen.length
    await client.send({ kind: "respond", requestId: second.ask.requestId, answer: { kind: "cancelled" } })
    await settledAfter(events, from)
    expect(events.seen.slice(from)).toContainEqual({ kind: "item", item: { role: "agent", parts: [{ kind: "text", text: "(cancelled)" }] }, cursor: "4" })
  })

  test("abort withdraws a pending question and ends a sleeping turn", async () => {
    const { client } = await spawnFake()
    const events = eventCollector(client)
    await client.send({ kind: "prompt", delivery: "start", message: "ask me" })
    await events.next(event => event.kind === "request")
    let from = events.seen.length
    expect(await client.send({ kind: "abort" })).toEqual({ kind: "accepted" })
    await settledAfter(events, from)
    expect(events.seen.slice(from)[0]).toEqual({ kind: "answered", requestId: "q1" })
    await client.send({ kind: "prompt", delivery: "start", message: "sleep" })
    await events.next(event => event.kind === "status" && event.status === "running" && events.seen.indexOf(event) > from)
    from = events.seen.length
    expect(await client.send({ kind: "abort" })).toEqual({ kind: "accepted" })
    await settledAfter(events, from)
    expect(events.seen.slice(from)).toContainEqual({ kind: "item", item: { role: "agent", parts: [{ kind: "text", text: "(stopped)" }] }, cursor: "4" })
  })

  test("a delivery the program does not declare is refused before a byte is written; a declared one queues mid-turn", async () => {
    const { client, directory } = await spawnFake()
    const events = eventCollector(client)
    expect(await client.send({ kind: "prompt", message: "x", delivery: "steer" }))
      .toEqual({ kind: "refused", message: "The agent program does not steer while a turn runs.", untaken: true })
    expect(events.seen.filter(event => event.kind === "status" && event.status === "running")).toHaveLength(0)
    await client.send({ kind: "prompt", delivery: "start", message: "sleep" })
    await events.next(event => event.kind === "status" && event.status === "running")
    expect(await client.send({ kind: "prompt", delivery: "start", message: "later on" })).toMatchObject({ kind: "refused", message: expect.stringContaining("mid-turn") })
    expect(await client.send({ kind: "prompt", message: "later on", delivery: "queue" })).toEqual({ kind: "accepted" })
    expect(await events.next(event => event.kind === "queue")).toEqual({ kind: "queue", queued: [{ delivery: "queue", message: "later on" }] })
    const from = events.seen.length
    await client.send({ kind: "abort" })
    await events.next(event => event.kind === "item" && event.item.parts.some(part => part.kind === "text" && part.text === "You said: later on"))
    expect(events.seen.slice(from).map(event => event.kind)).toContain("settled")
    expect((await Bun.file(join(directory, "fake-agent.jsonl")).text()).split("\n").filter(line => line !== "")).toHaveLength(4)
  })

  test("a withdraw answers with the words the program took back, in order, and its queue empties", async () => {
    const { client } = await spawnFake()
    const events = eventCollector(client)
    await client.send({ kind: "prompt", delivery: "start", message: "sleep" })
    await events.next(event => event.kind === "status" && event.status === "running")
    await client.send({ kind: "prompt", message: "first", delivery: "queue" })
    await client.send({ kind: "prompt", message: "second", delivery: "queue" })
    const from = events.seen.length
    expect(await client.send({ kind: "withdraw" })).toEqual({ kind: "withdrawn", messages: ["first", "second"] })
    expect(events.seen.slice(from)).toContainEqual({ kind: "queue", queued: [] })
    expect(events.seen.some(event => (event.kind as string) === "withdrawn")).toBe(false)
  })

  test("configure is accepted or refused in the program's own words, and the facts it moves arrive as chips and a description", async () => {
    const { client } = await spawnFake()
    const events = eventCollector(client)
    expect(await client.send({ kind: "configure", setting: "model", value: "fake-9" }))
      .toEqual({ kind: "refused", message: 'The fake agent has no model "fake-9".', untaken: true })
    expect(await client.send({ kind: "configure", setting: "colour", value: "blue" }))
      .toEqual({ kind: "refused", message: 'The fake agent has no setting "colour".', untaken: true })
    const from = events.seen.length
    expect(await client.send({ kind: "configure", setting: "model", value: "fake-2" })).toEqual({ kind: "accepted" })
    const described = await events.next(event => event.kind === "described" && events.seen.indexOf(event) >= from) as Extract<ConversationEvent, { kind: "described" }>
    expect(events.seen.slice(from)[0]).toEqual({ kind: "chips", chips: [{ label: "wearing", value: "fake-2" }] })
    expect(described.commandId).toBeUndefined()
    expect(described.program.chips).toEqual([{ label: "wearing", value: "fake-2" }])
    const before = events.seen.length
    expect(await client.send({ kind: "configure", setting: "compact", value: null })).toEqual({ kind: "accepted" })
    await settledAfter(events, before)
    await events.next(event => event.kind === "status" && event.status === "idle" && event.busy === undefined && events.seen.indexOf(event) >= before)
    expect(events.seen.slice(before)).toEqual([
      { kind: "status", status: "idle", busy: "compacting" },
      { kind: "item", item: { role: "note", parts: [{ kind: "note", text: "compacted", note: "compaction" }] }, cursor: "1" },
      { kind: "settled", cursor: "1" },
      { kind: "status", status: "idle" },
    ])
  })

  test("a standing child pages its own history by cursor", async () => {
    const { client } = await spawnFake()
    const events = eventCollector(client)
    for (const message of ["one", "two"]) {
      const from = events.seen.length
      await client.send({ kind: "prompt", delivery: "start", message })
      await settledAfter(events, from)
    }
    const from = events.seen.length
    expect(await client.send({ kind: "history" })).toEqual({ kind: "accepted" })
    const first = await events.next(event => event.kind === "history" && events.seen.indexOf(event) >= from) as Extract<ConversationEvent, { kind: "history" }>
    expect(first.items.map(entry => entry.cursor)).toEqual(["1", "2"])
    expect(first.next).toBe("2")
    expect(first.commandId).toBe("tend-cmd-4")
    await client.send({ kind: "history", cursor: first.next })
    const second = await events.next(event => event.kind === "history" && event.commandId === "tend-cmd-5") as Extract<ConversationEvent, { kind: "history" }>
    expect(second.items.map(entry => entry.cursor)).toEqual(["3", "4"])
    expect(second.next).toBeUndefined()
    const transport = fakeAgentTransport()
    expect(transport.transcript!.select(second.items.map(entry => ({ n: Number(entry.cursor), who: entry.item.role, parts: entry.item.parts })), { limit: 10 }).items)
      .toEqual(second.items)
  })

  test("the exit is minted by the daemon, with the program's last words; every pending request answers refused", async () => {
    const { client } = await spawnFake()
    const events = eventCollector(client)
    const quitting = client.send({ kind: "prompt", delivery: "start", message: "quit" })
    const pending = client.send({ kind: "describe" })
    const exited = await events.next(event => event.kind === "exited")
    expect(exited).toEqual({ kind: "exited", code: 3, reason: "fake agent quit\n" })
    expect(await quitting).toEqual({ kind: "accepted" })
    expect(await pending).toEqual({ kind: "refused", message: "The agent program exited (3) before answering." })
    expect(await client.send({ kind: "describe" })).toEqual({ kind: "refused", message: "The agent program has exited.", untaken: true })
    expect(events.kinds().filter(kind => kind === "exited")).toHaveLength(1)
    await client.closed
  })

  test("the minted exit carries last words that were still in the pipe when the exit was observed", async () => {
    const gate = Promise.withResolvers<void>()
    const launch = launchOf()
    const client = await spawnTransport(launch.spawn, { timers: defaultClock.timers, now: defaultClock.now, scope: runtime.scope("services"), transport: launch.program.transport!, spawn: input => {
      const processChild = Bun.spawn([input.executable, ...input.args], { cwd: input.cwd, env: input.env, stdin: "pipe", stdout: "pipe", stderr: "pipe" })
      const reader = processChild.stderr.getReader()
      const stderr = new ReadableStream<Uint8Array>({
        async pull(controller) {
          await gate.promise
          const next = await reader.read()
          if (next.done) { reader.releaseLock(); controller.close() }
          else controller.enqueue(next.value)
        },
        async cancel() { await reader.cancel(); reader.releaseLock() },
      }, { highWaterMark: 0 })
      return { stdout: processChild.stdout, stderr, stdin: processChild.stdin, exited: processChild.exited, kill: signal => processChild.kill(signal), pid: processChild.pid }
    } })
    clients.push(client)
    const events = eventCollector(client)
    void client.send({ kind: "prompt", delivery: "start", message: "quit" })
    const observed = await client.exited
    expect(observed).toEqual({ code: 3, stderrTail: "" })
    expect(events.kinds()).not.toContain("exited")
    gate.resolve()
    expect(await events.next(event => event.kind === "exited")).toEqual({ kind: "exited", code: 3, reason: "fake agent quit\n" })
  })

  test("a program that refuses the probe is refused speakably, in its own words, and is not left running", async () => {
    const owner = runtime.scope("services")
    const launch = launchOf("--old")
    await expect(spawnTransport(launch.spawn, { timers: defaultClock.timers, now: defaultClock.now, scope: owner, transport: launch.program.transport! }))
      .rejects.toThrow('does not speak the transport Tend requires ("describe" refused: This fake agent predates who.)')
    expect(owner.activeChildren).toBe(0)
  })

  const announcing = (...onWho: string[]) => [
    "const out = (frame) => process.stdout.write(JSON.stringify(frame) + '\\n')",
    "out({ remember: { session: 'gone.jsonl' } })",
    "out({ is: 'free' })",
    "require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {",
    "  const frame = JSON.parse(line)",
    "  if (frame.do !== 'who') return",
    ...onWho,
    "})",
  ].join("\n")
  const describesItself = "  out({ me: { label: 'lost agent', settings: [], commands: [], chips: [] } })"

  test("a program that describes itself and then declines the probe for a reason of its own is refused in its words alone, and is not left running", async () => {
    const owner = runtime.scope("services")
    const attempt = spawnTransport({ executable: process.execPath, args: ["-e", announcing(
      describesItself,
      "  out({ no: frame.id, why: 'The lost agent could not load its session; it is kept for the next try.' })",
    )] }, { timers: defaultClock.timers, now: defaultClock.now, scope: owner, transport: fakeAgentTransport() })
    await expect(attempt).rejects.toBeInstanceOf(ProgramRefusal)
    await expect(attempt).rejects.toThrow(/^The lost agent could not load its session; it is kept for the next try\.$/)
    expect(owner.activeChildren).toBe(0)
  })

  test("a program that declines the probe without describing itself is still one that does not speak the transport", async () => {
    const owner = runtime.scope("services")
    await expect(spawnTransport({ executable: process.execPath, args: ["-e", announcing(
      "  out({ no: frame.id, why: 'This agent has no who.' })",
    )] }, { timers: defaultClock.timers, now: defaultClock.now, scope: owner, transport: fakeAgentTransport() }))
      .rejects.toThrow(/^This agent program does not speak the transport Tend requires \("describe" refused: This agent has no who\.\)\.$/)
    expect(owner.activeChildren).toBe(0)
  })

  test("a description that arrives after the program declined the probe, in the same chunk, does not make the refusal its own", async () => {
    const owner = runtime.scope("services")
    await expect(spawnTransport({ executable: process.execPath, args: ["-e", announcing(
      "  process.stdout.write(JSON.stringify({ no: frame.id, why: 'This agent has no who.' }) + '\\n' +",
      "    JSON.stringify({ me: { label: 'late agent', settings: [], commands: [], chips: [] }, id: frame.id }) + '\\n')",
    )] }, { timers: defaultClock.timers, now: defaultClock.now, scope: owner, transport: fakeAgentTransport() }))
      .rejects.toThrow(/^This agent program does not speak the transport Tend requires \("describe" refused: This agent has no who\.\)\.$/)
    expect(owner.activeChildren).toBe(0)
  })

  const describedThenLog = (...onLog: string[]) => [
    "const out = (frame) => process.stdout.write(JSON.stringify(frame) + '\\n')",
    "require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {",
    "  const frame = JSON.parse(line)",
    "  if (frame.do === 'who') { out({ me: { label: 'older agent', settings: [], commands: [], chips: [] }, id: frame.id }); out({ ok: frame.id }); return }",
    "  if (frame.do !== 'log') return",
    ...onLog,
    "})",
  ].join("\n")
  const describeThenHistory: ChildTransport = { ...fakeAgentTransport(), probe: [{ kind: "describe" }, { kind: "history" }] }

  test("a later probe declined after an earlier one described the program is still a transport mismatch: the capability it proves is what is missing", async () => {
    const owner = runtime.scope("services")
    await expect(spawnTransport({ executable: process.execPath, args: ["-e", describedThenLog(
      "  out({ no: frame.id, why: 'unknown command: log' })",
    )] }, { timers: defaultClock.timers, now: defaultClock.now, scope: owner, transport: describeThenHistory }))
      .rejects.toThrow(/^This agent program does not speak the transport Tend requires \("history" refused: unknown command: log\)\.$/)
    expect(owner.activeChildren).toBe(0)
  })

  test("a later probe the daemon refuses itself after the program described itself keeps the transport framing: the program never said no", async () => {
    const owner = runtime.scope("services")
    const base = fakeAgentTransport()
    const reports: string[] = []
    await expect(spawnTransport({ executable: process.execPath, args: ["-e", describedThenLog()] }, { timers: defaultClock.timers, now: defaultClock.now, scope: owner, report: message => { reports.push(message) }, transport: {
      ...describeThenHistory,
      encode: (request, station) => {
        if (request.kind === "probe" && request.probe.kind === "history") throw new Error("no history here")
        return base.encode(request, station)
      },
    } }))
      .rejects.toThrow(/^This agent program does not speak the transport Tend requires \("history" refused: The agent program's transport could not encode "history": no history here\)\.$/)
    expect(reports).toEqual(['[tend] The agent program\'s transport could not encode "history": no history here'])
    expect(owner.activeChildren).toBe(0)
  })

  const FAKE_CODEX = new URL("../../../../tests/acceptance/agents/fake-codex", import.meta.url).pathname
  const codexSpawn = (...args: string[]) => {
    const home = temporary.createSync("tend-codex-home-")
    directories.push(home)
    return { executable: FAKE_CODEX, args: ["app-server", ...args], cwd: home, env: { ...process.env as Record<string, string>, CODEX_HOME: home } }
  }

  test("a Codex build without skills registration refuses the probe before trusting the conversation", async () => {
    const owner = runtime.scope("services")
    await expect(spawnTransport(codexSpawn("--without-skills"), { timers: defaultClock.timers, now: defaultClock.now,
      scope: owner,
      transport: codexTransport({ guidance: "Reach Tend through `tend`." }),
      skills: { root: "/state/sess-1/tend-skills", names: ["day-assistant"] },
    })).rejects.toThrow(/^This agent program does not speak the transport Tend requires \("describe" refused: Method not found: skills\/extraRoots\/set\)\.$/)
    expect(owner.activeChildren).toBe(0)
  })

  test("a Codex revive whose thread is gone is refused as a revive with its thread kept, with guidance or without", async () => {
    for (const transport of [codexTransport({}), codexTransport({ guidance: "be nice" })]) {
      const owner = runtime.scope("services")
      await expect(spawnTransport(codexSpawn(), { timers: defaultClock.timers, now: defaultClock.now, scope: owner, transport, resume: { threadId: "thr_missing" } }))
        .rejects.toThrow(/^Codex could not resume its thread \(Thread not found: thr_missing\); the conversation was not revived and its thread is kept for the next try\.$/)
      expect(owner.activeChildren).toBe(0)
    }
  })

  test("a Codex build that lacks thread/start does not speak the transport, with guidance or without, though it answered the models first", async () => {
    for (const transport of [codexTransport({}), codexTransport({ guidance: "g" })]) {
      const owner = runtime.scope("services")
      await expect(spawnTransport(codexSpawn("--threadless"), { timers: defaultClock.timers, now: defaultClock.now, scope: owner, transport }))
        .rejects.toThrow(/^This agent program does not speak the transport Tend requires \("describe" refused: Method not found: thread\/start\)\.$/)
      expect(owner.activeChildren).toBe(0)
    }
  })

  test("a program that describes itself but never acknowledges the probe is still refused as one that does not speak the transport, on injected time", async () => {
    const clock = manualTimers({ startsAt: 0, settle: () => {} })
    const owner = runtime.scope("services")
    const described = Promise.withResolvers<void>()
    const attempt = spawnTransport({ executable: process.execPath, args: ["-e", announcing(describesItself)] }, {
      scope: owner, transport: fakeAgentTransport(), timers: clock.timers, now: clock.now, probeTimeoutMs: 120_000,
      spawn: input => {
        const processChild = Bun.spawn([input.executable, ...input.args], { cwd: input.cwd, env: input.env, stdin: "pipe", stdout: "pipe", stderr: "pipe" })
        const reader = processChild.stdout.getReader()
        const decoder = new TextDecoder()
        let heard = ""
        const stdout = new ReadableStream<Uint8Array>({
          async pull(controller) {
            if (heard.includes('"me"')) described.resolve()
            const next = await reader.read()
            if (next.done) { reader.releaseLock(); controller.close() }
            else { heard += decoder.decode(next.value, { stream: true }); controller.enqueue(next.value) }
          },
          async cancel() { await reader.cancel(); reader.releaseLock() },
        }, { highWaterMark: 0 })
        return { stdout, stderr: processChild.stderr, stdin: processChild.stdin, exited: processChild.exited, kill: signal => processChild.kill(signal), pid: processChild.pid }
      },
    })
    void attempt.catch(() => {})
    await clock.whenPending(pending => pending.includes(120_000))
    await described.promise
    await clock.advance(120_000)
    await expect(attempt).rejects.toThrow('This agent program does not speak the transport Tend requires ("describe" refused: The agent program did not acknowledge "describe" within 120 seconds.)')
    expect(owner.activeChildren).toBe(0)
  })

  test("a program that never echoes the command id is refused at the probe, on injected time", async () => {
    const clock = manualTimers({ startsAt: 0, settle: () => {} })
    const owner = runtime.scope("services")
    const launch = launchOf("--mute")
    const attempt = spawnTransport(launch.spawn, { scope: owner, transport: launch.program.transport!, timers: clock.timers, now: clock.now, probeTimeoutMs: 120_000 })
    void attempt.catch(() => {})
    await clock.whenPending(pending => pending.includes(120_000))
    await clock.advance(120_000)
    await expect(attempt).rejects.toThrow('"describe" refused: The agent program did not acknowledge "describe" within 120 seconds.')
    await expect(attempt).rejects.toBeInstanceOf(ProgramRefusal)
    expect(owner.activeChildren).toBe(0)
  })

  test("a request the program never acknowledges answers refused on injected time, and the next request is unaffected", async () => {
    const clock = manualTimers({ startsAt: 0, settle: () => {} })
    const { client } = await spawnFake(["--deaf"], { timers: clock.timers, now: clock.now, requestTimeoutMs: 30_000 })
    const pending = client.send({ kind: "configure", setting: "model", value: "fake-2" })
    await clock.whenPending(waits => waits.length > 0)
    expect(clock.pending()).toEqual([30_000])
    await clock.advance(30_000)
    expect(await pending).toEqual({ kind: "refused", message: 'The agent program did not acknowledge "configure" within 30 seconds.' })
    const second = client.send({ kind: "abort" }, { timeoutMs: 5_000 })
    await clock.whenPending(waits => waits.length > 0)
    expect(clock.pending()).toEqual([5_000])
    await clock.advance(5_000)
    expect(await second).toEqual({ kind: "refused", message: 'The agent program did not acknowledge "abort" within 5 seconds.' })
    expect(clock.pending()).toEqual([])
  })

  test("a program that exits before its probe is refused with its last words", async () => {
    const owner = runtime.scope("services")
    await expect(spawnTransport({ executable: process.execPath, args: ["-e", "process.stderr.write('no agent here'); process.exit(7)"] },
      { timers: defaultClock.timers, now: defaultClock.now, scope: owner, transport: fakeAgentTransport() }))
      .rejects.toThrow("The agent program exited (7) before it could be probed. It said: no agent here")
    expect(owner.activeChildren).toBe(0)
  })
})

describe("the transport driver's replay budget", () => {
  const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value)

  const floodTransport = (): ChildTransport => ({
    kind: "child",
    framing: "ndjson",
    deliveries: [],
    promptLimits: { attachments: 8, images: 4 },
    probe: [{ kind: "describe" }],
    memo0: null,
    encode: (request, { commandId }) => request.kind === "probe" ? [{ do: "who", id: commandId }] : [{ do: "flood", id: commandId }],
    decode: (frame, memo) => {
      const events: ConversationEvent[] = []
      if (isRecord(frame) && typeof frame.n === "number") events.push({ kind: "statusLine", text: String(frame.n) })
      if (isRecord(frame) && typeof frame.ok === "string") events.push({ kind: "accepted", commandId: frame.ok })
      return { events, memo }
    },
  })

  const scriptLaunch = (source: string) => {
    const directory = temporary.createSync("tend-transport-script-")
    directories.push(directory)
    const script = join(directory, "agent.mjs")
    writeFileSync(script, source)
    return { executable: process.execPath, args: [script] }
  }

  const bigHandshakeScript = `import { createInterface } from "node:readline"
for (let i = 0; i < 5000; i += 1) console.log(JSON.stringify({ n: i }))
const input = createInterface({ input: process.stdin, crlfDelay: Infinity })
input.on("line", (line) => { const frame = JSON.parse(line); if (frame.do === "who") console.log(JSON.stringify({ ok: frame.id })) })
input.on("close", () => process.exit(0))`

  const lateFloodScript = `import { createInterface } from "node:readline"
const input = createInterface({ input: process.stdin, crlfDelay: Infinity })
input.on("line", (line) => {
  const frame = JSON.parse(line)
  if (frame.do === "who") { console.log(JSON.stringify({ ok: frame.id })); return }
  if (frame.do === "flood") { for (let i = 0; i < 500; i += 1) console.log(JSON.stringify({ n: i })) }
})
input.on("close", () => process.exit(0))`

  test("a decoded replay over a thousand frames reaches the first subscriber whole and in order", async () => {
    const client = await spawnTransport(scriptLaunch(bigHandshakeScript), { timers: defaultClock.timers, now: defaultClock.now, scope: runtime.scope("services"), transport: floodTransport() })
    clients.push(client)
    const seen: number[] = []
    const whole = Promise.withResolvers<void>()
    client.decoded(decoded => {
      if (isRecord(decoded.frame) && typeof decoded.frame.n === "number") seen.push(decoded.frame.n)
      if (seen.length === 5_000) whole.resolve()
    })
    await whole.promise
    expect(seen).toEqual(Array.from({ length: 5_000 }, (_, index) => index))
  })

  test("a replay that overflows before an accepted probe refuses startup and joins the child", async () => {
    const owner = runtime.scope("services")
    const reports: string[] = []
    await expect(spawnTransport(scriptLaunch(bigHandshakeScript), { timers: defaultClock.timers, now: defaultClock.now, scope: owner, transport: floodTransport(), replayBudget: { maxBytes: 256 }, report: message => { reports.push(message) } }))
      .rejects.toBeInstanceOf(ProgramRefusal)
    expect(reports.some(message => message.includes("256-byte bound"))).toBe(true)
    expect(owner.activeChildren).toBe(0)
  })

  test("a replay that overflows after the probe but before the host attaches refuses the subscription, never a partial transcript", async () => {
    const owner = runtime.scope("services")
    const reports: string[] = []
    const overflowed = Promise.withResolvers<void>()
    const client = await spawnTransport(scriptLaunch(lateFloodScript), { timers: defaultClock.timers, now: defaultClock.now, scope: owner, transport: floodTransport(), replayBudget: { maxBytes: 2_048 }, report: message => {
      reports.push(message)
      if (message.includes("2048-byte bound")) overflowed.resolve()
    } })
    clients.push(client)
    const pending = client.send({ kind: "abort" })
    await overflowed.promise
    let caught: unknown
    try { client.decoded(() => {}) } catch (error) { caught = error }
    expect(caught).toBeInstanceOf(ReplayRefusal)
    expect((caught as ReplayRefusal).limit).toBe("bytes")
    expect(reports.some(message => message.includes("2048-byte bound"))).toBe(true)
    expect(await pending).toMatchObject({ kind: "refused" })
    await client.close()
    expect(owner.activeChildren).toBe(0)
  })
})

describe("the transport driver's own laws", () => {
  const wrapped = (over: Partial<ChildTransport>): ChildTransport => ({ ...fakeAgentTransport(), ...over })
  const reportsOf = () => {
    const reports: string[] = []
    return { reports, report: (message: string) => { reports.push(message) } }
  }

  test("a decode that throws retires the program speakably: the exit names the fault", async () => {
    const launch = launchOf()
    const { reports, report } = reportsOf()
    const base = fakeAgentTransport()
    const client = await spawnTransport(launch.spawn, { timers: defaultClock.timers, now: defaultClock.now, scope: runtime.scope("services"), report, transport: wrapped({
      decode: (frame, memo) => {
        if (typeof frame === "object" && frame !== null && (frame as { is?: string }).is === "busy") throw new Error("cannot fold busy")
        return base.decode(frame, memo)
      },
    }) })
    clients.push(client)
    const events = eventCollector(client)
    await client.send({ kind: "prompt", delivery: "start", message: "hello" })
    const exited = await events.next(event => event.kind === "exited")
    expect(exited).toMatchObject({ kind: "exited", reason: expect.stringContaining("could not decode a frame; the program was retired: cannot fold busy") })
    expect(exited).not.toHaveProperty("code", 0)
    expect(reports[0]).toContain("could not decode a frame")
    expect(events.seen.filter(event => event.kind === "status" && event.status === "running")).toHaveLength(0)
  })

  test("an event the SDK does not publish is dropped at the seam with its diagnosis; the rest of the frame and the program go on", async () => {
    const launch = launchOf()
    const { reports, report } = reportsOf()
    const base = fakeAgentTransport()
    const client = await spawnTransport(launch.spawn, { timers: defaultClock.timers, now: defaultClock.now, scope: runtime.scope("services"), report, transport: wrapped({
      decode: (frame, memo) => {
        const folded = base.decode(frame, memo)
        if (typeof frame === "object" && frame !== null && (frame as { is?: string }).is === "busy") {
          return { ...folded, events: [
            { kind: "status", status: "running", extra: true } as unknown as ConversationEvent,
            { kind: "item", item: { role: "system", parts: [] } } as unknown as ConversationEvent,
            { kind: "weather", fine: true } as unknown as ConversationEvent,
            ...folded.events,
          ] }
        }
        return folded
      },
    }) })
    clients.push(client)
    const events = eventCollector(client)
    const from = events.seen.length
    expect(await client.send({ kind: "prompt", delivery: "start", message: "hello" })).toEqual({ kind: "accepted" })
    await settledAfter(events, from)
    expect(events.seen.slice(from).filter(event => event.kind === "status" && event.status === "running")).toHaveLength(1)
    expect(events.seen.some(event => "extra" in event || (event as { kind: string }).kind === "weather")).toBe(false)
    expect(events.seen.some(event => event.kind === "item" && (event.item.role as string) === "system")).toBe(false)
    expect(events.seen.some(event => event.kind === "exited")).toBe(false)
    expect(reports.filter(line => line.includes("malformed"))).toEqual([
      expect.stringContaining('malformed "status" event; it was dropped: event carries an unknown key "extra"'),
      expect.stringContaining('malformed "item" event; it was dropped: event.item.role'),
      expect.stringContaining('malformed "weather" event; it was dropped: event.kind'),
    ])
  })

  test("a reply the transport hands back beside a frame's events is written to the program at once, unread", async () => {
    const launch = launchOf()
    const base = fakeAgentTransport()
    const client = await spawnTransport(launch.spawn, { timers: defaultClock.timers, now: defaultClock.now, scope: runtime.scope("services"), transport: wrapped({
      decode: (frame, memo) => {
        const folded = base.decode(frame, memo)
        return typeof frame === "object" && frame !== null && "weather" in frame
          ? { ...folded, reply: [{ id: "reply-1", do: "hum" }] }
          : folded
      },
    }) })
    clients.push(client)
    const events = eventCollector(client)
    const refused = await events.next(event => event.kind === "refused" && event.commandId === "reply-1")
    expect(refused).toMatchObject({ kind: "refused", message: expect.stringContaining('does not do "hum"') })
    expect(events.seen.some(event => event.kind === "exited")).toBe(false)
  })

  test("a memo past its bound retires the program; one within it is carried frame to frame", async () => {
    const launch = launchOf()
    const { reports, report } = reportsOf()
    const base = fakeAgentTransport()
    const client = await spawnTransport(launch.spawn, { timers: defaultClock.timers, now: defaultClock.now, scope: runtime.scope("services"), report, memoBoundBytes: 1_500, transport: wrapped({
      memo0: { open: [], seen: "" },
      decode: (frame, memo) => {
        const folded = base.decode(frame, memo)
        return { events: folded.events, memo: { ...(folded.memo as object), seen: `${(memo as { seen: string }).seen}${"x".repeat(100)}` } }
      },
    }) })
    clients.push(client)
    const events = eventCollector(client)
    expect(events.kinds()).toContain("described")
    await client.send({ kind: "prompt", delivery: "start", message: "grow" })
    const exited = await events.next(event => event.kind === "exited")
    expect(exited).toMatchObject({ kind: "exited", reason: expect.stringContaining("past the 1500-byte bound") })
    expect(reports.some(message => message.includes("past the 1500-byte bound"))).toBe(true)
    expect(events.kinds()).toContain("delta")
    expect(events.kinds()).toContain("statusLine")
    expect(events.kinds()).not.toContain("settled")
  })

  test("the memo is weighed on a cadence, not per frame: a runaway inside one turn is caught within the cadence", async () => {
    const launch = launchOf()
    const { reports, report } = reportsOf()
    const base = fakeAgentTransport()
    let decoded = 0
    const client = await spawnTransport(launch.spawn, { timers: defaultClock.timers, now: defaultClock.now, scope: runtime.scope("services"), report, memoBoundBytes: 1_500, transport: wrapped({
      memo0: { open: [], seen: "" },
      decode: (frame, memo) => {
        decoded += 1
        const folded = base.decode(frame, memo)
        return { events: folded.events, memo: { ...(folded.memo as object), seen: `${(memo as { seen: string }).seen}${"x".repeat(1_000)}` } }
      },
    }) })
    clients.push(client)
    const events = eventCollector(client)
    let accepted = 0
    for (let turn = 0; !events.seen.some(event => event.kind === "exited"); turn += 1) {
      const outcome = await client.send({ kind: "configure", setting: "model", value: turn % 2 === 0 ? "fake-2" : "fake-1" })
      if (outcome.kind === "refused") break
      accepted += 1
    }
    const exited = await events.next(event => event.kind === "exited")
    expect(exited).toMatchObject({ kind: "exited", reason: expect.stringContaining("past the 1500-byte bound") })
    expect(reports.some(message => message.includes("past the 1500-byte bound"))).toBe(true)
    expect(events.kinds()).not.toContain("settled")
    expect(decoded).toBe(MEMO_WEIGH_EVERY_FRAMES + 1)
    expect(accepted).toBeGreaterThan(1)
  })

  test("a memo Tend cannot serialise is refused the same way — at the probe, where it is cheapest", async () => {
    const launch = launchOf()
    const { report } = reportsOf()
    const owner = runtime.scope("services")
    await expect(spawnTransport(launch.spawn, { timers: defaultClock.timers, now: defaultClock.now, scope: owner, report, transport: wrapped({
      decode: () => ({ events: [], memo: { cycle: 1n } }),
    }) })).rejects.toThrow("kept a memo Tend cannot bound")
    expect(owner.activeChildren).toBe(0)
  })

  test("an adapter-decoded exit only lends its reason; the daemon mints one exit from what it observed", async () => {
    const launch = launchOf()
    const base = fakeAgentTransport()
    const client = await spawnTransport(launch.spawn, { timers: defaultClock.timers, now: defaultClock.now, scope: runtime.scope("services"), transport: wrapped({
      decode: (frame, memo) => typeof frame === "object" && frame !== null && "weather" in frame
        ? { events: [{ kind: "exited", code: 99, reason: "the forecast" }], memo }
        : base.decode(frame, memo),
    }) })
    clients.push(client)
    const events = eventCollector(client)
    expect(events.kinds()).not.toContain("exited")
    await client.send({ kind: "prompt", delivery: "start", message: "quit" })
    expect(await events.next(event => event.kind === "exited")).toEqual({ kind: "exited", code: 3, reason: "the forecast" })
    expect(events.kinds().filter(kind => kind === "exited")).toHaveLength(1)
  })

  test("encode is handed the fold's memo as decode last left it, and the record's resume as the launch was — read, never written", async () => {
    const launch = launchOf()
    const stations: { commandId: string; memo?: unknown; resume?: unknown }[] = []
    const base = fakeAgentTransport()
    const client = await spawnTransport(launch.spawn, { timers: defaultClock.timers, now: defaultClock.now, scope: runtime.scope("services"), resume: { session: "kept" }, transport: wrapped({
      memo0: { frames: 0 },
      decode: (frame, memo) => {
        const folded = base.decode(frame, undefined)
        return { ...folded, memo: { frames: ((memo as { frames: number }).frames) + 1 } }
      },
      encode: (request, station) => {
        stations.push({ ...station })
        return base.encode(request, { commandId: station.commandId })
      },
    }) })
    clients.push(client)
    expect(stations[0]).toEqual({ commandId: "tend-cmd-1", memo: { frames: 0 }, resume: { session: "kept" } })
    await client.send({ kind: "describe" })
    const later = stations.at(-1)!
    expect(later.resume).toEqual({ session: "kept" })
    expect((later.memo as { frames: number }).frames).toBeGreaterThan(0)
    const bare = launchOf()
    const bareStations: { commandId: string; memo?: unknown; resume?: unknown }[] = []
    const bareClient = await spawnTransport(bare.spawn, { timers: defaultClock.timers, now: defaultClock.now, scope: runtime.scope("services"), transport: wrapped({
      encode: (request, station) => { bareStations.push({ ...station }); return base.encode(request, station) },
    }) })
    clients.push(bareClient)
    expect(Object.keys(bareStations[0]!)).toEqual(["commandId", "memo"])
  })

  test("a decoded resume event advances the memo and leaves the record's launch resume untouched", async () => {
    const launch = launchOf()
    const stations: { commandId: string; memo?: unknown; resume?: unknown }[] = []
    const base = fakeAgentTransport()
    const client = await spawnTransport(launch.spawn, { timers: defaultClock.timers, now: defaultClock.now, scope: runtime.scope("services"), resume: { session: "launched" }, transport: wrapped({
      memo0: { frames: 0 },
      decode: (frame, memo) => {
        const folded = base.decode(frame, undefined)
        const frames = (memo as { frames: number }).frames + 1
        return { ...folded, events: [...folded.events, { kind: "resume" as const, resume: { session: `named-${String(frames)}` } }], memo: { frames } }
      },
      encode: (request, station) => { stations.push({ ...station }); return base.encode(request, { commandId: station.commandId }) },
    }) })
    clients.push(client)
    expect(stations[0]).toEqual({ commandId: "tend-cmd-1", memo: { frames: 0 }, resume: { session: "launched" } })
    await client.send({ kind: "describe" })
    const later = stations.at(-1)!
    expect(later.resume).toEqual({ session: "launched" })
    expect((later.memo as { frames: number }).frames).toBeGreaterThan(0)
  })

  test("an encode that throws is the adapter's refusal, not the program's; zero frames is an immediate acceptance", async () => {
    const launch = launchOf()
    const { reports, report } = reportsOf()
    const base = fakeAgentTransport()
    const client = await spawnTransport(launch.spawn, { timers: defaultClock.timers, now: defaultClock.now, scope: runtime.scope("services"), report, transport: wrapped({
      encode: (request, station) => {
        if (request.kind === "abort") throw new Error("no abort here")
        if (request.kind === "history") return []
        return base.encode(request, station)
      },
    }) })
    clients.push(client)
    expect(await client.send({ kind: "abort" })).toEqual({ kind: "refused", message: 'The agent program\'s transport could not encode "abort": no abort here', untaken: true })
    expect(reports[0]).toContain("could not encode")
    expect(await client.send({ kind: "history" })).toEqual({ kind: "accepted" })
    expect(await client.send({ kind: "describe" })).toEqual({ kind: "accepted" })
  })

  test("closing the driver refuses what was still pending and every scope it opened is released", async () => {
    const owner = runtime.scope("services")
    const clock = manualTimers({ startsAt: 0, settle: () => {} })
    const launch = launchOf("--deaf")
    const client = await spawnTransport(launch.spawn, { scope: owner, transport: launch.program.transport!, timers: clock.timers, now: clock.now })
    const pending = client.send({ kind: "abort" })
    await clock.whenPending(waits => waits.length > 0)
    await client.close()
    expect(await pending).toMatchObject({ kind: "refused", message: expect.stringMatching(/stopping|exited/) })
    expect(await client.send({ kind: "describe" })).toMatchObject({ kind: "refused" })
    await client.closed
    expect(owner.activeChildren).toBe(0)
    expect(clock.pending()).toEqual([])
  })
})

describe("the transport driver's own cancellation", () => {
  const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value)

  const handAgent = () => {
    const encoder = new TextEncoder()
    let emit = (_bytes: Uint8Array): void => {}
    let finish = (): void => {}
    const stdout = new ReadableStream<Uint8Array>({ start(controller) {
      emit = (bytes) => { controller.enqueue(bytes) }
      finish = () => { try { controller.close() } catch {  } }
    } })
    const stderr = new ReadableStream<Uint8Array>({ start(controller) { controller.close() } })
    const exit = Promise.withResolvers<number>()
    void exit.promise.catch(() => {})
    const speak = (frame: unknown): void => { emit(encoder.encode(`${JSON.stringify(frame)}\n`)) }
    const written: string[] = []
    const write = (chunk: unknown): number => {
      const text = typeof chunk === "string" ? chunk : String(chunk)
      written.push(text)
      const line = text.endsWith("\n") ? text.slice(0, -1) : text
      if (line !== "") {
        const frame = JSON.parse(line) as Record<string, unknown>
        if (frame.do === "who") speak({ ok: String(frame.id) })
      }
      return text.length
    }
    return {
      process: {
        stdout,
        stderr,
        stdin: { write, flush: () => 0, end: () => 0 },
        kill: () => { finish(); exit.resolve(0) },
        exited: exit.promise,
      },
      speak,
      written,
    }
  }

  const handTransport = (): ChildTransport => ({
    kind: "child",
    framing: "ndjson",
    deliveries: [],
    promptLimits: { attachments: 8, images: 4 },
    probe: [{ kind: "describe" }],
    memo0: null,
    encode: (request, { commandId }) => [{ do: request.kind === "probe" ? "who" : "other", kind: request.kind, id: commandId }],
    decode: (frame, memo) => {
      const events: ConversationEvent[] = []
      if (isRecord(frame) && typeof frame.ok === "string") events.push({ kind: "accepted", commandId: frame.ok })
      if (isRecord(frame) && typeof frame.no === "string") events.push({ kind: "refused", commandId: frame.no, message: "the program said no" })
      return { events, memo }
    },
  })

  const spawnHand = async (options: Partial<Parameters<typeof spawnTransport>[1]> = {}) => {
    const child = handAgent()
    const client = await spawnTransport({ executable: "unused", args: [] }, { timers: defaultClock.timers, now: defaultClock.now, scope: runtime.scope("services"), transport: handTransport(), spawn: () => child.process, ...options })
    clients.push(client)
    return { child, client }
  }

  test("a request cancelled before it is sent writes no frame", async () => {
    const { child, client } = await spawnHand()
    const before = child.written.length
    const controller = new AbortController()
    controller.abort()
    expect(await client.send({ kind: "prompt", delivery: "start", message: "never sent" }, { signal: controller.signal }))
      .toEqual({ kind: "refused", message: "The prompt request was cancelled before it was sent.", untaken: true })
    expect(child.written.length).toBe(before)
    expect(await client.send({ kind: "describe" }, { signal: controller.signal }))
      .toEqual({ kind: "refused", message: "The describe request was cancelled before it was sent.", untaken: true })
    expect(child.written.length).toBe(before)
  })

  test("a prompt stays admitted through a slow in-turn compaction and is delivered once", async () => {
    const clock = manualTimers({ startsAt: 0, settle: () => {} })
    const { child, client } = await spawnHand({ timers: clock.timers, now: clock.now })
    const sent = client.request({ kind: "prompt", delivery: "start", message: "compact, then send" })
    await clock.whenPending(waits => waits.length === 1)
    expect(child.written.filter(frame => frame.includes('"kind":"prompt"'))).toHaveLength(1)
    await clock.advance(31_000)
    expect(clock.pending()).toEqual([10 * 60_000 - 31_000])
    child.speak({ ok: sent.commandId })
    expect(await sent.outcome).toEqual({ kind: "accepted" })
    expect(child.written.filter(frame => frame.includes('"kind":"prompt"'))).toHaveLength(1)
    await clock.whenPending(waits => waits.length === 0)
  })

  test("a prompt whose program never answers remains bounded", async () => {
    const clock = manualTimers({ startsAt: 0, settle: () => {} })
    const { client } = await spawnHand({ timers: clock.timers, now: clock.now })
    const sent = client.request({ kind: "prompt", delivery: "start", message: "unanswered" })
    await clock.whenPending(waits => waits.length === 1)
    await clock.advance(10 * 60_000)
    expect(await sent.outcome).toEqual({ kind: "refused", message: 'The agent program did not acknowledge "prompt" within 600 seconds.' })
    expect(clock.pending()).toEqual([])
  })

  test("cancelling a request before its acknowledgement settles it refused, releases its timer, and leaves other commands alone", async () => {
    const clock = manualTimers({ startsAt: 0, settle: () => {} })
    const { child, client } = await spawnHand({ timers: clock.timers, now: clock.now })
    const controller = new AbortController()
    const cancelled = client.request({ kind: "prompt", delivery: "start", message: "cancel me" }, { signal: controller.signal })
    const unrelated = client.request({ kind: "abort" })
    expect(child.written.length).toBe(3)
    await clock.whenPending(waits => waits.length === 2)
    controller.abort()
    expect(await cancelled.outcome).toEqual({ kind: "refused", message: "The prompt request was cancelled." })
    expect(clock.pending()).toEqual([30_000])
    child.speak({ ok: unrelated.commandId })
    expect(await unrelated.outcome).toEqual({ kind: "accepted" })
    await clock.whenPending(waits => waits.length === 0)
  })

  test("an acknowledgement releases the client's timer and listener, and a later cancellation is inert", async () => {
    const clock = manualTimers({ startsAt: 0, settle: () => {} })
    const { child, client } = await spawnHand({ timers: clock.timers, now: clock.now })
    const controller = new AbortController()
    const sent = client.request({ kind: "prompt", delivery: "start", message: "ack me" }, { signal: controller.signal })
    await clock.whenPending(waits => waits.length === 1)
    child.speak({ ok: sent.commandId })
    expect(await sent.outcome).toEqual({ kind: "accepted" })
    await clock.whenPending(waits => waits.length === 0)
    controller.abort()
    expect(clock.pending()).toEqual([])
    const after = client.request({ kind: "describe" })
    child.speak({ ok: after.commandId })
    expect(await after.outcome).toEqual({ kind: "accepted" })
  })

  test("a request that is never acknowledged and never cancelled still refuses on its own deadline", async () => {
    const clock = manualTimers({ startsAt: 0, settle: () => {} })
    const { client } = await spawnHand({ timers: clock.timers, now: clock.now })
    const sent = client.request({ kind: "describe" })
    await clock.whenPending(waits => waits.length > 0)
    expect(clock.pending()).toEqual([30_000])
    await clock.advance(30_000)
    expect(await sent.outcome).toEqual({ kind: "refused", message: 'The agent program did not acknowledge "describe" within 30 seconds.' })
    expect(clock.pending()).toEqual([])
  })

  const abortingChild = (controller: AbortController) => {
    const encoder = new TextEncoder()
    let emit = (_bytes: Uint8Array): void => {}
    let finish = (): void => {}
    const stdout = new ReadableStream<Uint8Array>({ start(stream) {
      emit = (bytes) => { stream.enqueue(bytes) }
      finish = () => { try { stream.close() } catch {  } }
    } })
    const stderr = new ReadableStream<Uint8Array>({ start(stream) { stream.close() } })
    const exit = Promise.withResolvers<number>()
    void exit.promise.catch(() => {})
    const written: string[] = []
    const write = (chunk: unknown): number => {
      const text = typeof chunk === "string" ? chunk : String(chunk)
      written.push(text)
      const line = text.endsWith("\n") ? text.slice(0, -1) : text
      if (line !== "") {
        const frame = JSON.parse(line) as Record<string, unknown>
        if (frame.do === "who") emit(encoder.encode(`${JSON.stringify({ ok: String(frame.id) })}\n`))
        else if (frame.step !== undefined) controller.abort()
      }
      return text.length
    }
    return {
      process: {
        stdout,
        stderr,
        stdin: { write, flush: () => 0, end: () => 0 },
        kill: () => { finish(); exit.resolve(0) },
        exited: exit.promise,
      },
      written,
      speak: (frame: unknown) => { emit(encoder.encode(`${JSON.stringify(frame)}\n`)) },
    }
  }

  const multiFrameTransport = (): ChildTransport => ({
    ...handTransport(),
    encode: (request, { commandId }) => request.kind === "probe"
      ? [{ do: "who", id: commandId }]
      : request.kind === "describe"
        ? [1, 2, 3].map(step => ({ do: "multi", step, id: commandId }))
        : [{ do: "other", id: commandId }],
  })

  test("a signal that fires during encode refuses a zero-frame request instead of accepting it", async () => {
    const controller = new AbortController()
    const client = await spawnTransport({ executable: "unused", args: [] }, { timers: defaultClock.timers, now: defaultClock.now,
      scope: runtime.scope("services"),
      transport: {
        ...handTransport(),
        encode: (request, { commandId }) => {
          if (request.kind === "describe") { controller.abort(); return [] }
          return [{ do: request.kind === "probe" ? "who" : "other", id: commandId }]
        },
      },
      spawn: () => handAgent().process,
    })
    clients.push(client)
    expect(await client.send({ kind: "describe" }, { signal: controller.signal }))
      .toEqual({ kind: "refused", message: "The describe request was cancelled before it was sent.", untaken: true })
  })

  test("a signal that fires during a multi-frame write stops the rest of that request and leaves others alone", async () => {
    const controller = new AbortController()
    const child = abortingChild(controller)
    const client = await spawnTransport({ executable: "unused", args: [] }, { timers: defaultClock.timers, now: defaultClock.now,
      scope: runtime.scope("services"),
      transport: multiFrameTransport(),
      spawn: () => child.process,
    })
    clients.push(client)
    const unrelated = client.request({ kind: "abort" })
    const cancelled = client.request({ kind: "describe" }, { signal: controller.signal })
    expect(await cancelled.outcome).toEqual({ kind: "refused", message: "The describe request was cancelled." })
    const written = child.written.filter(line => line.includes('"do":"multi"')).map(line => JSON.parse(line) as { step: number })
    expect(written.map(frame => frame.step)).toEqual([1])
    child.speak({ ok: unrelated.commandId })
    expect(await unrelated.outcome).toEqual({ kind: "accepted" })
  })
})
