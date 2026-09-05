import { expect, test } from "bun:test"
import { createTerminalAttachments, type AttachmentBackend } from "./terminal-attachments"

const opened = { id: "lease-one", sessionId: "recorded-session", rows: 24, cols: 80 }
const harness = (command = async (_id: string): Promise<unknown> => ({ argv: ["ssh", "devbox", "zellij attach recorded"] })) => {
  const processes: Array<{
    options: Parameters<AttachmentBackend>[0]
    writes: number[][]
    sizes: number[][]
    stopped: number
  }> = []
  const host = createTerminalAttachments({ command, spawn: options => {
    const process = { options, writes: [] as number[][], sizes: [] as number[][], stopped: 0 }
    processes.push(process)
    return {
      write: bytes => { process.writes.push([...bytes]) },
      resize: (rows, cols) => { process.sizes.push([rows, cols]) },
      stop: async () => { process.stopped++ },
    }
  } })
  return { host, processes }
}

test("attachment runs only the recorded command and streams arbitrary terminal bytes", async () => {
  const { host, processes } = harness()
  try {
    const stream = await host.open("device:A", opened, new AbortController().signal)
    const reader = stream.getReader()
    await reader.read() // Immediate keepalive opens even a quiet terminal.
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
  const { host, processes } = harness(() => new Promise(done => { resolve = done }))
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
  const host = createTerminalAttachments({ command: async () => ({ argv: ["bash"] }), spawn: () => ({
    write() {}, resize() {}, stop: () => new Promise(resolve => { releases.push(resolve) }),
  }) })
  for (let i = 0; i < 8; i++) {
    const stream = await host.open("device:A", { ...opened, id: `lease-${i}` }, new AbortController().signal)
    await stream.cancel()
  }
  await expect(host.open("device:A", opened, new AbortController().signal)).rejects.toThrow()
  releases.forEach(release => release())
  await host.stop()
})
