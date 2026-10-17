import { afterEach, beforeEach, expect, test } from "bun:test"
import { createTerminalAttachments, endMarkerOf, outputBeforeMarker, type AttachmentBackend } from "./terminal-attachments"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import type { Timers } from "../runtime/timers"

let runtime: DaemonRuntime
beforeEach(() => { runtime = createDaemonRuntime() })
afterEach(() => runtime.dispose())

const opened = { id: "lease-one", sessionId: "recorded-session", rows: 24, cols: 80 }
const recorded = async (_id: string): Promise<unknown> => ({ argv: ["ssh", "devbox", "zellij attach recorded"] })
const harness = (options: { command?: (id: string) => Promise<unknown>; spawn?: AttachmentBackend; runtime?: DaemonRuntime; timers?: Timers } = {}) => {
  const timers = options.timers ?? testClock({ startsAt: 0 }).timers
  const owner = (options.runtime ?? runtime).scope("services")
  const processes: Array<{
    options: Parameters<AttachmentBackend>[0]
    writes: number[][]
    sizes: number[][]
    stopped: number
  }> = []
  const host = createTerminalAttachments({ scope: owner, command: options.command ?? recorded, timers, spawn: options.spawn ?? (spawned => {
    const process = { options: spawned, writes: [] as number[][], sizes: [] as number[][], stopped: 0 }
    processes.push(process)
    return {
      write: bytes => { process.writes.push([...bytes]) },
      resize: (rows, cols) => { process.sizes.push([rows, cols]) },
      stop: async () => { process.stopped++ },
    }
  }) })
  return { host, processes, owner }
}

test("attachment runs only the recorded command and streams arbitrary terminal bytes", async () => {
  const { host, processes } = harness()
  try {
    const stream = await host.open("device:A", opened, new AbortController().signal)
    const reader = stream.getReader()
    await reader.read()
    expect(processes[0]!.options.command.argv).toEqual(["ssh", "devbox", "zellij attach recorded"])
    processes[0]!.options.data(new Uint8Array([0, 27, 255]))
    expect(JSON.parse(new TextDecoder().decode((await reader.read()).value))).toEqual({ kind: "chunk", bytes: [0, 27, 255] })
    host.write("device:A", opened.id, [3, 9, 27])
    host.resize("device:A", opened.id, 40, 120)
    expect(processes[0]!.writes).toEqual([[3, 9, 27]])
    expect(processes[0]!.sizes).toEqual([[40, 120]])
    await reader.cancel()
  } finally { await host.stop() }
  expect(processes[0]!.stopped).toBe(1)
})

test("another device cannot write, resize or close an attachment even with its exact ID", async () => {
  const { host, processes } = harness()
  try {
    const stream = await host.open("device:A", opened, new AbortController().signal)
    expect(() => host.write("device:B", opened.id, [3])).toThrow()
    expect(() => host.resize("device:B", opened.id, 20, 40)).toThrow()
    await host.close("device:B", opened.id)
    expect(processes[0]!.stopped).toBe(0)
    host.write("device:A", opened.id, [65])
    expect(processes[0]!.writes).toEqual([[65]])
    await stream.cancel()
  } finally { await host.stop() }
})

test("disconnect during command lookup prevents a late process from spawning", async () => {
  let resolve!: (value: unknown) => void
  const { host, processes } = harness({ command: () => new Promise(done => { resolve = done }) })
  const caller = new AbortController()
  const opening = host.open("device:A", opened, caller.signal)
  caller.abort()
  resolve({ argv: ["bash"] })
  await expect(opening).rejects.toThrow()
  await host.stop()
  expect(processes).toHaveLength(0)
})

test("duplicate opens do not spawn another process and invalid input never reaches the PTY", async () => {
  const { host, processes } = harness()
  try {
    await host.open("device:A", opened, new AbortController().signal)
    await expect(host.open("device:A", opened, new AbortController().signal)).rejects.toThrow()
    for (const bytes of [[256], [-1], [1.1], new Array(8193).fill(0)]) {
      expect(() => host.write("device:A", opened.id, bytes)).toThrow()
    }
    for (const rows of [0, -1, 1001, 1.2]) expect(() => host.resize("device:A", opened.id, rows, 80)).toThrow()
    expect(processes).toHaveLength(1)
    expect(processes[0]!.writes).toEqual([])
    expect(processes[0]!.sizes).toEqual([])
  } finally { await host.stop() }
})

test("an unread flood ends its attachment instead of retaining unlimited output", async () => {
  const { host, processes } = harness()
  const stream = await host.open("device:A", opened, new AbortController().signal)
  processes[0]!.options.data(new Uint8Array(1024 * 1024))
  await host.stop()
  expect(processes[0]!.stopped).toBe(1)
  expect((await new Response(stream).text()).length).toBeLessThan(270_000)
})

test("shutdown closes active streams exactly once and refuses later admission", async () => {
  const { host, processes } = harness()
  const stream = await host.open("device:A", opened, new AbortController().signal)
  await host.stop()
  await host.stop()
  await expect(host.open("device:A", opened, new AbortController().signal)).rejects.toThrow()
  await new Response(stream).text()
  expect(processes[0]!.stopped).toBe(1)
})

test("attachment admission stays bounded while earlier clients are still being reaped", async () => {
  const releases: Array<() => void> = []
  const { host } = harness({ spawn: () => ({
    write() {}, resize() {}, stop: () => new Promise(resolve => { releases.push(resolve) }),
  }) })
  const cancellations: Promise<void>[] = []
  for (let i = 0; i < 16; i++) {
    const stream = await host.open(i < 8 ? "device:A" : "device:B", { ...opened, id: `lease-${i}` }, new AbortController().signal)
    cancellations.push(stream.cancel())
  }
  await expect(host.open("device:A", opened, new AbortController().signal)).rejects.toThrow()
  await expect(host.open("device:C", opened, new AbortController().signal)).rejects.toThrow()
  await Promise.resolve()
  releases.forEach(release => release())
  await Promise.all(cancellations)
  await host.stop()
})

test("root shutdown owns attachment retirement and closes admission without an explicit host stop", async () => {
  const { host, processes, owner } = harness()
  try {
    await host.open("device:A", opened, new AbortController().signal)
    await runtime.dispose()
    expect(processes[0]!.stopped).toBe(1)
    await expect(host.open("device:A", { ...opened, id: "after-stop" }, new AbortController().signal)).rejects.toThrow()
    expect(owner.activeChildren).toBe(0)
  } finally { await host.stop() }
})

test("stream cancellation joins the returned attach process before it resolves", async () => {
  const entered = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  let stops = 0
  const { host } = harness({
    spawn: () => ({ write() {}, resize() {}, stop: async () => { stops++; entered.resolve(); await release.promise } }),
  })
  const stream = await host.open("device:A", opened, new AbortController().signal)
  const cancelling = stream.cancel()
  let cancelled = false
  void cancelling.then(() => { cancelled = true })
  try {
    await entered.promise
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(cancelled).toBe(false)
    expect(stops).toBe(1)
  } finally {
    release.resolve()
    await cancelling
    await host.stop()
  }
  expect(stops).toBe(1)
})

test("root shutdown cancels a held lookup and fences its late command", async () => {
  const command = Promise.withResolvers<unknown>()
  const { host, processes, owner } = harness({ command: () => command.promise })
  const opening = host.open("device:A", opened, new AbortController().signal)
  const refused = opening.catch(error => error)
  await runtime.dispose()
  expect(await refused).toBeInstanceOf(Error)
  expect(owner.activeChildren).toBe(0)
  command.resolve({ argv: ["too-late"] })
  await Promise.resolve()
  expect(processes).toHaveLength(0)
})

test("command lookup still expires after five seconds and cannot spawn on late completion", async () => {
  const command = Promise.withResolvers<unknown>()
  const clock = testClock({ startsAt: 0 })
  const { host, processes } = harness({ command: () => command.promise, timers: clock.timers })
  let settled = false
  const opening = host.open("device:A", opened, new AbortController().signal).finally(() => { settled = true })
  void opening.catch(() => undefined)
  await new Promise(resolve => setImmediate(resolve))
  expect(clock.pending()).toEqual([5_000])
  await clock.advance(4_999)
  expect(settled).toBe(false)
  await clock.advance(1)
  await expect(opening).rejects.toThrow("The Tend session attachment is unavailable.")
  command.resolve({ argv: ["too-late"] })
  await host.stop()
  expect(processes).toHaveLength(0)
})

for (const trigger of ["end", "root shutdown"] as const) {
  test(`synchronous ${trigger} during spawn retains the returned process until retirement`, async () => {
    const entered = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    let shutdown: Promise<void> | undefined
    let stops = 0
    const { host } = harness({
      spawn: ({ end }) => {
        if (trigger === "end") end()
        else shutdown = runtime.dispose()
        return { write() {}, resize() {}, stop: async () => { stops++; entered.resolve(); await release.promise } }
      },
    })
    let openedStream = false
    const opening = host.open("device:A", opened, new AbortController().signal).then(stream => {
      openedStream = true
      return stream
    })
    await entered.promise
    let retired = false
    const closing = host.close("device:A", opened.id).then(() => { retired = true })
    try {
      await new Promise(resolve => setTimeout(resolve, 0))
      expect(openedStream).toBe(false)
      expect(retired).toBe(false)
      expect(stops).toBe(1)
    } finally {
      release.resolve()
      await opening
      await closing
      await shutdown
      await host.stop()
    }
    expect(stops).toBe(1)
  })
}

test("failed retirement keeps its lease reserved and propagates through the daemon owner", async () => {
  const failing = createDaemonRuntime()
  const failed = new Error("fixture could not observe process exit")
  let stops = 0
  const { host } = harness({
    runtime: failing,
    spawn: () => ({ write() {}, resize() {}, stop: async () => { stops++; throw failed } }),
  })
  const stream = await host.open("device:A", opened, new AbortController().signal)
  await expect(stream.cancel()).rejects.toBe(failed)
  await expect(host.open("device:A", opened, new AbortController().signal)).rejects.toThrow()
  await expect(host.close("device:A", opened.id)).rejects.toBe(failed)
  await expect(host.stop()).rejects.toBe(failed)
  await expect(failing.dispose()).rejects.toThrow("Daemon cleanup did not finish cleanly")
  expect(stops).toBe(1)
})

test("successful repeated attachment cycles release identity and scope registrations", async () => {
  const { host, processes, owner } = harness()
  for (let i = 0; i < 40; i++) {
    const stream = await host.open("device:A", opened, new AbortController().signal)
    await stream.cancel()
  }
  expect(processes.every(process => process.stopped === 1)).toBe(true)
  await host.stop()
  expect(owner.activeChildren).toBe(0)
})

for (const trigger of ["abort", "backpressure", "end", "abort with throwing diagnostic"] as const) {
  test(`failed ${trigger} retirement reports once before shutdown and retains failed custody`, async () => {
    const failing = createDaemonRuntime()
    const failed = new Error("fixture retirement failed")
    const attempted = Promise.withResolvers<void>()
    const diagnostics: unknown[] = []
    let process: Parameters<AttachmentBackend>[0] | undefined
    let stops = 0
    const host = createTerminalAttachments({
      scope: failing.scope("services"), command: recorded, timers: testClock({ startsAt: 0 }).timers,
      onCleanupError: error => {
        diagnostics.push(error)
        if (trigger === "abort with throwing diagnostic") throw new Error("diagnostic sink failed")
      },
      spawn: options => {
        process = options
        return { write() {}, resize() {}, stop: async () => {
          stops++
          attempted.resolve()
          throw failed
        } }
      },
    })
    const caller = new AbortController()
    try {
      await host.open("device:A", opened, caller.signal)
      if (trigger.startsWith("abort")) caller.abort()
      else if (trigger === "end") process!.end()
      else process!.data(new Uint8Array(1024 * 1024))
      await attempted.promise
      await new Promise(resolve => setTimeout(resolve, 0))
      expect(diagnostics).toEqual([failed])
      await expect(host.open("device:A", opened, new AbortController().signal)).rejects.toThrow()
      await expect(host.close("device:A", opened.id)).rejects.toBe(failed)
      await expect(host.close("device:A", opened.id)).rejects.toBe(failed)
      await expect(host.stop()).rejects.toBe(failed)
      await expect(failing.dispose()).rejects.toThrow("Daemon cleanup did not finish cleanly")
      expect(stops).toBe(1)
      expect(diagnostics).toEqual([failed])
    } finally {
      await Promise.allSettled([host.stop(), failing.dispose()])
    }
  })
}

test("a session leader's end marker is cut from the output wherever chunks split it, and nothing after it is passed on", () => {
  const marker = endMarkerOf("nonce-1")
  const bytes = (text: string) => new TextEncoder().encode(text)
  const text = (data: Uint8Array) => new TextDecoder().decode(data)
  const whole = `last words\r\n${marker}typed after`
  for (let split = 0; split <= whole.length; split++) {
    const scan = outputBeforeMarker(marker)
    const first = scan(bytes(whole.slice(0, split)))
    const second = first.ended ? { data: new Uint8Array(0), ended: true } : scan(bytes(whole.slice(split)))
    expect([text(first.data) + text(second.data), second.ended]).toEqual(["last words\r\n", true])
  }
  const scan = outputBeforeMarker(marker)
  expect(text(scan(bytes("\x1b]tend-attachment-ended;nonce-2\x07")).data)).toBe("\x1b]tend-attachment-ended;nonce-2\x07")
  expect([text(scan(bytes("\x1b]tend")).data), text(scan(bytes(" not a marker")).data)]).toEqual(["", "\x1b]tend not a marker"])
})
