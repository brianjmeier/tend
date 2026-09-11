import { beforeEach, afterEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import {
  PiRpcRefusal,
  spawnPiRpc,
  type PiEvent,
  type PiRpcClient,
} from "./pi-rpc-client"

import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { ForeignWorkUnjoinedError } from "../runtime/foreign-work"
let runtime: DaemonRuntime
beforeEach(() => { runtime = createDaemonRuntime() })

const FAKE_PI = new URL("../../../../tests/acceptance/agents/fake-pi.ts", import.meta.url)
  .pathname

const scratch = mkdtempSync(join(tmpdir(), "tend-pi-rpc-"))
let sessionCounter = 0
const sessionPath = (): string =>
  join(scratch, `session-${(sessionCounter += 1)}.jsonl`)

const fixtureDirectories: string[] = []
const fixtureDirectory = (prefix: string) => {
  const directory = mkdtempSync(join(tmpdir(), prefix))
  fixtureDirectories.push(directory)
  return directory
}

const clients: PiRpcClient[] = []
const spawnFake = async (
  session: string,
  extra: string[] = [],
): Promise<PiRpcClient> => {
  const client = await spawnPiRpc({
    executable: "bun",
    args: [FAKE_PI, "--mode", "rpc", "--session", session, ...extra],
  }, { scope: runtime.scope("services") })
  clients.push(client)
  return client
}

/** Collects events from now on and answers the first one a predicate
 *  accepts — with a deadline, because a hung test poisons the whole run. */
const eventCollector = (client: PiRpcClient) => {
  const seen: PiEvent[] = []
  const waiters: {
    predicate: (event: PiEvent) => boolean
    resolve: (event: PiEvent) => void
  }[] = []
  client.events((event) => {
    seen.push(event)
    for (let index = waiters.length - 1; index >= 0; index -= 1) {
      if (waiters[index]!.predicate(event)) {
        const [waiter] = waiters.splice(index, 1)
        waiter!.resolve(event)
      }
    }
  })
  return {
    seen,
    next: (predicate: (event: PiEvent) => boolean, timeoutMs = 5_000) => {
      const already = seen.find(predicate)
      if (already !== undefined) return Promise.resolve(already)
      return new Promise<PiEvent>((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error("the awaited event never arrived")),
          timeoutMs,
        )
        waiters.push({
          predicate,
          resolve: (event) => {
            clearTimeout(timer)
            resolve(event)
          },
        })
      })
    },
  }
}

afterEach(async () => {
  for (const client of clients.splice(0)) {
    await client.close()
  }
  await runtime.dispose()
  for (const directory of fixtureDirectories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

describe("spawnPiRpc against fake-pi", () => {
  test("abort leaves a queued follow-up for the next normal turn", async () => {
    const client = await spawnFake(sessionPath())
    const events = eventCollector(client)
    await client.request({ type: "prompt", message: "sleep" })
    await client.request({ type: "prompt", message: "queued answer", streamingBehavior: "followUp" })
    await client.request({ type: "abort" })

    // The response follows all synchronous abort events in the RPC stream.
    const stopped = await client.request({ type: "get_messages" })
    expect(JSON.stringify(stopped.data)).toContain("(aborted)")
    expect(JSON.stringify(stopped.data)).not.toContain("queued answer")
    expect(events.seen.filter(event => event.type === "agent_start")).toHaveLength(1)

    await client.request({ type: "prompt", message: "resume normally" })
    const resumed = await client.request({ type: "get_messages" })
    expect(JSON.stringify(resumed.data)).toContain("You said: resume normally")
    expect(JSON.stringify(resumed.data)).toContain("You said: queued answer")
  })

  test("direct follow_up while idle queues until an ordinary prompt runs", async () => {
    const client = await spawnFake(sessionPath())
    const events = eventCollector(client)
    await client.request({ type: "follow_up", message: "queued while idle" })
    const idle = await client.request({ type: "get_messages" })
    expect(idle.data).toEqual({ messages: [] })
    expect(events.seen.some(event => event.type === "agent_start")).toBe(false)

    await client.request({ type: "prompt", message: "start normally" })
    const completed = await client.request({ type: "get_messages" })
    expect(JSON.stringify(completed.data)).toContain("You said: queued while idle")
  })

  test("one prompt end-to-end: ack, streamed events, settle, transcript", async () => {
    const session = sessionPath()
    const client = await spawnFake(session)
    const events = eventCollector(client)

    const ack = await client.request({ type: "prompt", message: "hello there" })
    expect(ack.success).toBe(true)

    await events.next((event) => event.type === "agent_settled")
    const kinds = events.seen.map((event) => event.type)
    expect(kinds).toContain("agent_start")
    expect(kinds).toContain("message_update")
    expect(kinds.indexOf("agent_end")).toBeLessThan(
      kinds.indexOf("agent_settled"),
    )

    const messages = await client.request({ type: "get_messages" })
    expect(messages.success).toBe(true)
    const list = (messages.data as { messages: { role: string }[] }).messages
    expect(list.map((message) => message.role)).toEqual(["user", "assistant"])
    expect(JSON.stringify(list)).toContain("You said: hello there")
  })

  test("the scripted edit streams cumulative partials and lands details.diff", async () => {
    const client = await spawnFake(sessionPath())
    const events = eventCollector(client)

    await client.request({ type: "prompt", message: "make an edit" })
    const end = await events.next(
      (event) => event.type === "tool_execution_end",
    )

    const result = end.result as { details?: { diff?: string } }
    expect(result.details?.diff).toContain("+recordSpawn(token)")
    const partials = events.seen
      .filter((event) => event.type === "tool_execution_update")
      .map(
        (event) =>
          (event.partialResult as { content: [{ text: string }] }).content[0]
            .text,
      )
    /* CUMULATIVE — each partial replaces the last, so the last one is the
       longest, not the concatenation. */
    expect(partials).toEqual(["editing…", "editing… still"])
  })

  test("a confirm blocks the turn until the answer is relayed", async () => {
    const client = await spawnFake(sessionPath())
    const events = eventCollector(client)

    await client.request({ type: "prompt", message: "ask me first" })
    const ask = await events.next(
      (event) => event.type === "extension_ui_request",
    )
    expect(ask.method).toBe("confirm")
    expect(
      events.seen.some((event) => event.type === "agent_settled"),
    ).toBe(false)

    client.notify({
      type: "extension_ui_response",
      id: ask.id as string,
      confirmed: true,
    })
    await events.next((event) => event.type === "agent_settled")

    const messages = await client.request({ type: "get_messages" })
    expect(JSON.stringify(messages.data)).toContain("You said yes.")
  })

  test("get_entries answers a durable cursor that goes quiet at the leaf", async () => {
    const client = await spawnFake(sessionPath())
    const events = eventCollector(client)
    await client.request({ type: "prompt", message: "hello" })
    await events.next((event) => event.type === "agent_settled")

    const whole = await client.request({ type: "get_entries" })
    const { entries, leafId } = whole.data as {
      entries: unknown[]
      leafId: string
    }
    expect(entries.length).toBeGreaterThan(0)

    const after = await client.request({ type: "get_entries", since: leafId })
    expect((after.data as { entries: unknown[] }).entries).toEqual([])
  })

  test("the session file is the durable record: a new child resumes it whole", async () => {
    const session = sessionPath()
    const first = await spawnFake(session)
    const events = eventCollector(first)
    await first.request({ type: "prompt", message: "remember this" })
    await events.next((event) => event.type === "agent_settled")
    first.kill()
    await first.exited

    const second = await spawnFake(session)
    const messages = await second.request({ type: "get_messages" })
    expect(JSON.stringify(messages.data)).toContain("You said: remember this")
  })

  test("a throwing listener does not tear the stream for anyone else", async () => {
    const client = await spawnFake(sessionPath())
    client.events(() => {
      throw new Error("a listener's own bug")
    })
    const events = eventCollector(client)
    await client.request({ type: "prompt", message: "hello" })
    await events.next((event) => event.type === "agent_settled")
    const state = await client.request({ type: "get_state" })
    expect(state.success).toBe(true)
  })

  test("events before the first subscriber replay to it whole, in order", async () => {
    const client = await spawnFake(sessionPath())
    await client.request({ type: "prompt", message: "hello" })
    /* The tape plays with no one listening. */
    await new Promise((resolve) => setTimeout(resolve, 300))
    const events = eventCollector(client)
    await events.next((event) => event.type === "agent_settled", 2_000)
    const kinds = events.seen.map((event) => event.type)
    expect(kinds.indexOf("agent_start")).toBeGreaterThanOrEqual(0)
    expect(kinds.indexOf("agent_start")).toBeLessThan(
      kinds.indexOf("agent_settled"),
    )
  })

  test("an old pi is refused speakably at the probe, not discovered later", async () => {
    const attempt = spawnPiRpc({
      executable: "bun",
      args: [FAKE_PI, "--session", sessionPath(), "--old"],
    }, { scope: runtime.scope("services") })
    await expect(attempt).rejects.toThrow(PiRpcRefusal)
    const again = spawnPiRpc({
      executable: "bun",
      args: [FAKE_PI, "--session", sessionPath(), "--old"],
    }, { scope: runtime.scope("services") })
    await expect(again).rejects.toThrow(/0\.84/)
  })

  test("a program that cannot start refuses with the system's sentence", async () => {
    await expect(
      spawnPiRpc({
        executable: "/nonexistent/definitely-not-pi",
        args: [],
      }, { scope: runtime.scope("services") }),
    ).rejects.toThrow(PiRpcRefusal)
  })

  test("death settles everything: exited resolves, pending requests answer false", async () => {
    const client = await spawnFake(sessionPath())
    /* "sleep" never settles, so this request's turn is still open when the
       child dies. The request itself was acked; the NEXT one hangs. */
    await client.request({ type: "prompt", message: "sleep" })
    const pending = client.request({ type: "get_messages" }, { timeoutMs: 30_000 })
    /* Give the write a beat, then kill mid-flight. */
    client.kill()
    const exit = await client.exited
    expect(exit.code).not.toBe(0)

    const answer = await pending
    /* Either pi answered before dying or the death answered for it —
       both are honest; a hang is the only wrong outcome. */
    expect(typeof answer.success).toBe("boolean")

    const afterDeath = await client.request({ type: "get_state" })
    expect(afterDeath.success).toBe(false)
    expect(afterDeath.error).toMatch(/exited/)
  })
})

describe("spawnPiRpc against the real pi", () => {
  /* No tokens are spent: the probe and get_commands never call a model.
     Skipped where pi is not installed (CI, fresh boxes). `--model-profile
     sub` because pi refuses to boot rpc mode with an unauthenticated
     default profile, and sub (openai-codex OAuth) is the one that is
     authenticated wherever this repo's owner runs tests. */
  const piPath = Bun.which("pi")
  test.skipIf(piPath === null)(
    "the probe passes and the command palette answers",
    async () => {
      const client = await spawnPiRpc({
        executable: piPath!,
        args: ["--mode", "rpc", "--session", sessionPath(), "--model-profile", "sub"],
      }, { scope: runtime.scope("services") })
      clients.push(client)
      const commands = await client.request({ type: "get_commands" })
      expect(commands.success).toBe(true)
    },
    20_000,
  )
})


describe("Pi RPC scope ownership", () => {
  const fixture = new URL("./test-support/pi-lifecycle-child.ts", import.meta.url).pathname
  const alive = (pid: number) => { try { process.kill(pid, 0); return true } catch { return false } }
  const waitFile = async (path: string) => {
    const deadline = Date.now() + 5_000
    while (!await Bun.file(path).exists()) {
      if (Date.now() > deadline) throw new Error(`Fixture did not create ${path}`)
      await Bun.sleep(5)
    }
    return Bun.file(path).text()
  }

  const commandFor = (directory: string, ...extra: string[]) => ({ executable: process.execPath,
    args: [fixture, "--control-directory", directory, ...extra] })
  const actualChild = (input: import("./pi-rpc-client").PiRpcSpawn) => Bun.spawn([input.executable, ...input.args], {
    cwd: input.cwd, env: input.env, stdin: "pipe", stdout: "pipe", stderr: "pipe",
  })
  const flatten = (error: unknown): unknown[] => error instanceof AggregateError ? error.errors.flatMap(flatten) : [error]

  test("death settles correlated requests before joined IO cleanup finishes", async () => {
    const directory = fixtureDirectory("tend-pi-flush-owner-")
    const owner = runtime.scope("services")
    const flushed = Promise.withResolvers<void>()
    let hold = false
    let processChild!: ReturnType<typeof actualChild>
    const client = await spawnPiRpc(commandFor(directory, "--hold-messages"), { scope: owner, spawn: input => {
      processChild = actualChild(input)
      return { stdout: processChild.stdout, stderr: processChild.stderr, exited: processChild.exited,
        kill: signal => processChild.kill(signal), stdin: {
          write: input => processChild.stdin.write(input), end: () => processChild.stdin.end(),
          flush: async () => { const size = await processChild.stdin.flush(); if (hold) await flushed.promise; return size },
        } }
    } })
    clients.push(client)
    hold = true
    const order: string[] = []
    void client.exited.then(() => { order.push("exit") })
    const pending = client.request({ type: "get_messages" })
    void pending.then(() => { order.push("answer") })
    await waitFile(join(directory, "held"))
    const closing = client.close()
    let joined = false
    void closing.then(() => { joined = true })
    try {
      await client.exited
      expect((await pending).success).toBe(false)
      expect(order).toEqual(["exit", "answer"])
      expect(joined).toBe(false)
      expect(await processChild.exited).not.toBeNull()
    } finally { flushed.resolve(); await closing }
    await client.closed
    expect(processChild.stdout.locked).toBe(false)
    expect(processChild.stderr.locked).toBe(false)
    expect(owner.activeChildren).toBe(0)
  })

  test("a request timeout frees only that request and late replies remain events", async () => {
    const directory = fixtureDirectory("tend-pi-request-owner-")
    const client = await spawnPiRpc(commandFor(directory, "--hold-messages"), { scope: runtime.scope("services") })
    clients.push(client)
    const events: PiEvent[] = []
    client.events(event => events.push(event))
    const answer = await client.request({ type: "get_messages" }, { timeoutMs: 20 })
    expect(answer.success).toBe(false)
    expect(answer.error).toContain("did not answer")
    expect((await client.request({ type: "get_state" })).success).toBe(true)
    await Bun.write(join(directory, "release"), "release")
    const deadline = Date.now() + 5_000
    while (!events.some(event => event.id === answer.id)) {
      if (Date.now() > deadline) throw new Error("The late response was not delivered")
      await Bun.sleep(5)
    }
    expect(events.find(event => event.id === answer.id)?.type).toBe("response")
  })

  test("natural exit drains final LF-only and unterminated event bytes before closed", async () => {
    const directory = fixtureDirectory("tend-pi-final-lines-")
    const client = await spawnPiRpc(commandFor(directory), { scope: runtime.scope("services") })
    clients.push(client)
    const events: PiEvent[] = []
    client.events(event => events.push(event))
    await client.request({ type: "bash", command: "framing" })
    await client.closed
    expect(events).toEqual([{ type: "fixture_line", text: "first\u2028second\u2029third" },
      { type: "fixture_last", text: "unterminated" }])
  })

  test("root retirement during the foreign spawn call still owns the returned child", async () => {
    const directory = fixtureDirectory("tend-pi-reentrant-acquire-")
    let processChild!: ReturnType<typeof actualChild>
    let closing!: Promise<void>
    const attempt = spawnPiRpc(commandFor(directory), { scope: runtime.scope("services"), spawn: input => {
      closing = runtime.dispose()
      processChild = actualChild(input)
      return processChild
    } })
    await expect(attempt).rejects.toThrow()
    await closing
    expect(await processChild.exited).not.toBeNull()
    expect(processChild.stdout.locked).toBe(false)
    expect(processChild.stderr.locked).toBe(false)
  })

  test("reader cancellation is joined and its failure cannot become clean shutdown", async () => {
    const local = createDaemonRuntime()
    const directory = fixtureDirectory("tend-pi-reader-owner-")
    const cancelling = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
    const failure = new Error("fixture cancellation failure")
    let processChild!: ReturnType<typeof actualChild>
    const client = await spawnPiRpc(commandFor(directory), { scope: local.scope("services"), spawn: input => {
      processChild = actualChild(input)
      const reader = processChild.stdout.getReader()
      const stdout = new ReadableStream<Uint8Array>({
        async pull(controller) {
          const next = await reader.read()
          if (next.done) controller.close()
          else controller.enqueue(next.value)
        },
        async cancel() {
          cancelling.resolve()
          try { await reader.cancel(); await release.promise; throw failure }
          finally { reader.releaseLock() }
        },
      }, { highWaterMark: 0 })
      return { stdout, stderr: processChild.stderr, stdin: processChild.stdin, exited: processChild.exited,
        kill: signal => processChild.kill(signal) }
    } })
    const closing = client.close()
    void closing.catch(() => {})
    let joined = false
    void closing.then(() => { joined = true }, () => { joined = true })
    await cancelling.promise
    await client.exited
    expect(joined).toBe(false)
    release.resolve()
    expect(flatten(await closing.catch(error => error))).toEqual([failure])
    expect(flatten(await local.dispose().catch(error => error))).toEqual([failure])
    expect(processChild.stdout.locked).toBe(false)
    expect(processChild.stderr.locked).toBe(false)
  })

  test("successful repeated child retirement releases every completed scope and reader", async () => {
    const owner = runtime.scope("services")
    for (let iteration = 0; iteration < 8; iteration += 1) {
      const directory = fixtureDirectory("tend-pi-repeat-owner-")
      let processChild!: ReturnType<typeof actualChild>
      const client = await spawnPiRpc(commandFor(directory), { scope: owner, spawn: input => processChild = actualChild(input) })
      await client.close()
      expect(owner.activeChildren).toBe(0)
      expect(processChild.stdout.locked).toBe(false)
      expect(processChild.stderr.locked).toBe(false)
    }
  })

  test("a failed write preserves its primary error before stdin cleanup failure", async () => {
    const local = createDaemonRuntime()
    const directory = fixtureDirectory("tend-pi-write-failure-")
    const primary = new Error("fixture write failed"), cleanup = new Error("fixture stdin end failed")
    let fail = false
    let processChild!: ReturnType<typeof actualChild>
    const client = await spawnPiRpc(commandFor(directory), { scope: local.scope("services"), spawn: input => {
      processChild = actualChild(input)
      return { stdout: processChild.stdout, stderr: processChild.stderr, exited: processChild.exited,
        kill: signal => processChild.kill(signal), stdin: {
          write: input => { if (fail) throw primary; return processChild.stdin.write(input) },
          flush: () => processChild.stdin.flush(),
          end: () => { processChild.stdin.end(); throw cleanup },
        } }
    } })
    fail = true
    const answer = await client.request({ type: "get_state" })
    expect(answer.success).toBe(false)
    expect(flatten(await client.closed.catch(error => error))).toEqual([primary, cleanup])
    expect(flatten(await local.dispose().catch(error => error))).toEqual([primary, cleanup])
    expect(await processChild.exited).not.toBeNull()
    expect(processChild.stdout.locked).toBe(false)
    expect(processChild.stderr.locked).toBe(false)
  })

  test("the drain waits a bounded time for pi's exit, says so, and keeps custody of the exit", async () => {
    const local = createDaemonRuntime()
    const directory = fixtureDirectory("tend-pi-drain-bound-")
    const reports: [string, unknown][] = []
    const exited = Promise.withResolvers<number>()
    let processChild!: ReturnType<typeof actualChild>
    const client = await spawnPiRpc(commandFor(directory), { scope: local.scope("services"), drainBoundMs: 40,
      report: (message, error) => reports.push([message, error]),
      spawn: input => {
        processChild = actualChild(input)
        /* A pi that ignores its kill and never reports an exit. */
        return { stdout: processChild.stdout, stderr: processChild.stderr, stdin: processChild.stdin, kill: () => {}, exited: exited.promise }
      } })
    const closing = client.close()
    let drained = false
    void closing.then(() => { drained = true }, () => { drained = true })
    const deadline = Date.now() + 5_000
    while (reports.length === 0) {
      if (Date.now() > deadline) throw new Error("the drain bound never reported")
      await Bun.sleep(5)
    }
    expect(reports[0]![0]).toContain("did not exit within the drain bound")
    expect(reports[0]![1]).toBeInstanceOf(ForeignWorkUnjoinedError)
    expect(drained).toBe(false)
    expect(await client.request({ type: "get_state" })).toMatchObject({ success: false, error: "pi is stopping." })

    processChild.kill()
    exited.resolve(await processChild.exited)
    await closing
    await client.closed
    expect(drained).toBe(true)
    await local.dispose()
    expect(processChild.stdout.locked).toBe(false)
    expect(processChild.stderr.locked).toBe(false)
  })

  test("failed exit observation joins readers and remains a failed close", async () => {
    const local = createDaemonRuntime()
    const directory = fixtureDirectory("tend-pi-exit-failure-")
    const failure = new Error("fixture exit observation failed")
    let processChild!: ReturnType<typeof actualChild>
    const client = await spawnPiRpc(commandFor(directory), { scope: local.scope("services"), spawn: input => {
      processChild = actualChild(input)
      return { stdout: processChild.stdout, stderr: processChild.stderr, stdin: processChild.stdin,
        kill: signal => processChild.kill(signal), exited: processChild.exited.then(() => { throw failure }) }
    } })
    const answer = await client.request({ type: "bash", command: "exit" })
    expect(answer.success).toBe(false)
    await expect(client.exited).rejects.toBe(failure)
    expect(flatten(await client.closed.catch(error => error))).toEqual([failure])
    expect(flatten(await local.dispose().catch(error => error))).toEqual([failure])
    expect(processChild.stdout.locked).toBe(false)
    expect(processChild.stderr.locked).toBe(false)
  })

  test("a corrupt oversized line retires its child and releases both readers", async () => {
    const directory = fixtureDirectory("tend-pi-overflow-")
    let processChild!: ReturnType<typeof actualChild>
    const client = await spawnPiRpc(commandFor(directory), { scope: runtime.scope("services"), spawn: input => processChild = actualChild(input) })
    expect((await client.request({ type: "bash", command: "overflow" })).success).toBe(false)
    expect((await client.exited).stderrTail).toContain("exceeded 32 MiB")
    await client.closed
    expect(processChild.stdout.locked).toBe(false)
    expect(processChild.stderr.locked).toBe(false)
  })

  test("root shutdown takes custody of a child while its first probe is held", async () => {
    const { createDaemonRuntime } = await import("../runtime/daemon-runtime")
    const runtime = createDaemonRuntime()
    const directory = fixtureDirectory("tend-pi-probe-owner-")
    const attempt = spawnPiRpc({ executable: process.execPath, args: [fixture, "--control-directory", directory, "--hold-probe"] },
      { scope: runtime.scope("services"), probeTimeoutMs: 10_000 })
    void attempt.catch(() => {})
    const pid = Number(await waitFile(join(directory, "pid")))
    await waitFile(join(directory, "held"))
    try {
      await runtime.dispose()
      expect(alive(pid)).toBe(false)
      await expect(attempt).rejects.toThrow(/stopp|exit|closed/i)
    } finally {
      await Bun.write(join(directory, "release"), "release")
      const client = await attempt.catch(() => undefined)
      client?.kill()
      await client?.exited
      await runtime.dispose()
    }
  }, 15_000)

  test("probe refusal joins a TERM-resistant child before returning the refusal", async () => {
    const { createDaemonRuntime } = await import("../runtime/daemon-runtime")
    const runtime = createDaemonRuntime()
    const directory = fixtureDirectory("tend-pi-refusal-owner-")
    const attempt = spawnPiRpc({ executable: process.execPath, args: [fixture, "--control-directory", directory, "--refuse-probe", "--ignore-term"] },
      { scope: runtime.scope("services") })
    void attempt.catch(() => {})
    const pid = Number(await waitFile(join(directory, "pid")))
    try {
      await expect(attempt).rejects.toThrow(/fixture refusal/)
      expect(alive(pid)).toBe(false)
      expect(await Bun.file(join(directory, "term")).text()).toBe("received")
    } finally {
      if (alive(pid)) process.kill(pid, 9)
      await runtime.dispose()
    }
  }, 15_000)

  /* CS-08: pi and what it starts are one process group. */
  const fakeLedger = () => {
    const recorded: number[] = []
    let forgotten = 0
    return { recorded, forgotten: () => forgotten, ledger: {
      record: async (pgid: number) => { recorded.push(pgid) },
      forget: async () => { forgotten += 1 },
    } }
  }
  const gone = async (pid: number) => {
    const deadline = Date.now() + 5_000
    while (alive(pid)) {
      if (Date.now() > deadline) return false
      await Bun.sleep(10)
    }
    return true
  }

  test("closing the client ends the loop pi backgrounded, then forgets the group's note", async () => {
    const local = createDaemonRuntime()
    const directory = fixtureDirectory("tend-pi-group-")
    const notes = fakeLedger()
    const client = await spawnPiRpc(commandFor(directory, "--background-loop"), { scope: local.scope("services"), processGroup: { ledger: notes.ledger } })
    const pid = Number(await waitFile(join(directory, "pid")))
    const loop = Number(await waitFile(join(directory, "loop-pid")))
    try {
      expect(alive(loop)).toBe(true)
      expect(notes.recorded).toEqual([pid])
      expect(notes.forgotten()).toBe(0)
      await client.close()
      expect(await gone(pid)).toBe(true)
      expect(await gone(loop)).toBe(true)
      expect(notes.forgotten()).toBe(1)
    } finally {
      for (const orphan of [pid, loop]) { if (alive(orphan)) process.kill(orphan, 9) }
      await local.dispose()
    }
  }, 15_000)

  test("a group that outlives SIGKILL is reported and its note is kept for the next boot", async () => {
    const local = createDaemonRuntime()
    const directory = fixtureDirectory("tend-pi-group-survivor-")
    const notes = fakeLedger()
    const reports: [string, unknown][] = []
    const sent: string[] = []
    let processChild!: ReturnType<typeof actualChild>
    const client = await spawnPiRpc(commandFor(directory), { scope: local.scope("services"),
      report: (message, error) => reports.push([message, error]),
      spawn: input => processChild = actualChild(input),
      /* A host whose signals reach the child but whose group never empties —
         the shape of a member the daemon may not signal. */
      processGroup: { ledger: notes.ledger, budget: { termGraceMs: 60, killGraceMs: 60 }, signals: { signal: (pgid, signal) => {
        expect(pgid).toBe(processChild.pid)
        if (signal !== 0) { sent.push(String(signal)); try { process.kill(pgid, signal) } catch { /* already gone */ } }
        return true
      } } } })
    try {
      await client.close()
      expect(sent[0]).toBe("SIGTERM")
      expect(sent.at(-1)).toBe("SIGKILL")
      expect(reports.map(([message]) => message).some(message => message.includes("survived SIGKILL"))).toBe(true)
      expect(notes.recorded).toEqual([processChild.pid])
      expect(notes.forgotten()).toBe(0)
    } finally {
      if (alive(processChild.pid)) process.kill(processChild.pid, 9)
      await local.dispose()
    }
  }, 15_000)
})
