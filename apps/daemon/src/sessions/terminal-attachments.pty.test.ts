import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { expect, test } from "bun:test"
import { createTerminalAttachments, spawnAttachmentPty } from "./terminal-attachments"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"

test("the shipped runtime carries real PTY input, output and resize; older Bun refuses explicitly", async () => {
  if (typeof Bun.Terminal !== "function") {
    expect(() => spawnAttachmentPty({ command: { argv: ["/bin/sh"] }, rows: 24, cols: 80, data() {}, end() {} })).toThrow("Bun 1.3.5")
    return
  }
  const runtime = createDaemonRuntime()
  const host = createTerminalAttachments({ scope: runtime.scope("services"), command: async () => ({ argv: ["/bin/sh", "-c",
    "stty size; printf 'READY\\n'; read value; stty size; printf 'VALUE:%s\\n' \"$value\"; read finish",
  ] }) })
  const caller = new AbortController()
  const stream = await host.open("device:test", { id: "pty-proof", sessionId: "recorded", rows: 24, cols: 80 }, caller.signal)
  const reader = stream.getReader()
  let text = ""
  let framed = ""
  const until = async (expected: string) => {
    while (!text.includes(expected)) {
      const next = await reader.read()
      if (next.done) throw new Error(`PTY ended before ${expected}: ${text}`)
      framed += new TextDecoder().decode(next.value)
      for (;;) {
        const newline = framed.indexOf("\n")
        if (newline < 0) break
        const line = framed.slice(0, newline)
        framed = framed.slice(newline + 1)
        if (line.trim() === "") continue
        const event = JSON.parse(line)
        if (event.kind === "chunk") text += new TextDecoder().decode(new Uint8Array(event.bytes))
      }
    }
  }
  try {
    await until("READY")
    expect(text).toContain("24 80")
    host.resize("device:test", "pty-proof", 30, 100)
    host.write("device:test", "pty-proof", [...new TextEncoder().encode("from-phone\n")])
    await until("VALUE:from-phone")
    expect(text).toContain("30 100")
    caller.abort()
    await reader.cancel()
  } finally { await host.stop(); await runtime.dispose() }
})

test("a real child ignoring TERM is killed after five seconds and reaped before stop resolves", async () => {
  if (typeof Bun.Terminal !== "function") return
  const directory = await mkdtemp(join(tmpdir(), "tend-attachment-term-"))
  const marker = join(directory, "term-observed")
  const ready = Promise.withResolvers<number>()
  let output = ""
  const process = spawnAttachmentPty({
    command: { argv: [globalThis.process.execPath, "-e", `
      import { writeFileSync } from "node:fs";
      process.on("SIGTERM", () => writeFileSync(process.env.TEND_TERM_MARKER, "TERM"));
      process.on("SIGHUP", () => {});
      setInterval(() => {}, 1000);
      console.log("READY:" + process.pid);
    `], env: { TEND_TERM_MARKER: marker } },
    rows: 24, cols: 80,
    data: bytes => {
      output += new TextDecoder().decode(bytes)
      const match = /READY:(\d+)/.exec(output)
      if (match !== null) ready.resolve(Number(match[1]))
    },
    end() {},
  })
  let timeout: ReturnType<typeof setTimeout> | undefined
  try {
    const pid = await Promise.race([
      ready.promise,
      new Promise<never>((_, reject) => { timeout = setTimeout(() => reject(new Error("PTY child did not become ready")), 3_000) }),
    ])
    clearTimeout(timeout)
    const started = performance.now()
    const stopping = process.stop()
    expect(process.stop()).toBe(stopping)
    await stopping
    expect(performance.now() - started).toBeGreaterThanOrEqual(4_900)
    expect(await readFile(marker, "utf8")).toBe("TERM")
    expect(() => globalThis.process.kill(pid, 0)).toThrow()
  } finally {
    clearTimeout(timeout)
    await process.stop()
    await rm(directory, { recursive: true, force: true })
  }
}, 15_000)
