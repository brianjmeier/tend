import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { expect, test } from "bun:test"
import { createAttachmentPty, createTerminalAttachments, spawnAttachmentPty } from "./terminal-attachments"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"

test("a real attachment owns its foreground terminal and receives SIGWINCH with the resized dimensions", async () => {
  if (typeof Bun.Terminal !== "function") return
  type Observation = { kind: string; pid: number; group: number; session: number; foreground: number; rows: number; cols: number; value?: string }
  const events = {
    ready: Promise.withResolvers<Observation>(),
    winch: Promise.withResolvers<Observation>(),
    echo: Promise.withResolvers<Observation>(),
    bye: Promise.withResolvers<Observation>(),
  }
  for (const event of Object.values(events)) void event.promise.catch(() => undefined)
  const ended = Promise.withResolvers<void>()
  const decoder = new TextDecoder()
  let text = ""
  let buffered = ""
  const bounded = async <T>(promise: Promise<T>, label: string, milliseconds = 3_000): Promise<T> => {
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      return await Promise.race([promise, new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} did not settle: ${text}`)), milliseconds)
      })])
    } finally { clearTimeout(timer) }
  }
  const attachment = spawnAttachmentPty({
    command: { argv: [process.execPath, "-e", `
      import { dlopen, FFIType } from "bun:ffi";
      const libc = dlopen(process.platform === "darwin" ? "/usr/lib/libSystem.B.dylib" : "libc.so.6", {
        getpgrp: { args: [], returns: FFIType.i32 },
        getsid: { args: [FFIType.i32], returns: FFIType.i32 },
        tcgetpgrp: { args: [FFIType.i32], returns: FFIType.i32 },
      });
      const observation = (kind, value) => {
        const size = Bun.spawnSync(["/bin/stty", "size"], { stdin: "inherit", stdout: "pipe", stderr: "pipe", timeout: 1_000 });
        if (size.exitCode !== 0) throw new Error("Could not read PTY dimensions: " + size.stderr.toString());
        const [rows, cols] = size.stdout.toString().trim().split(" ").filter(Boolean).map(Number);
        return { kind, value, pid: process.pid, group: libc.symbols.getpgrp(),
          session: libc.symbols.getsid(0), foreground: libc.symbols.tcgetpgrp(0), rows, cols };
      };
      const emit = (kind, value) => console.log("TEND_PTY:" + JSON.stringify(observation(kind, value)));
      process.on("SIGWINCH", () => emit("winch"));
      process.stdin.setEncoding("utf8");
      let input = "";
      process.stdin.on("data", chunk => {
        input += chunk;
        let newline;
        while ((newline = input.indexOf("\\n")) >= 0) {
          const value = input.slice(0, newline); input = input.slice(newline + 1);
          if (value === "exit") {
            process.stdout.write("TEND_PTY:" + JSON.stringify(observation("bye")) + "\\n", () => process.exit(0));
          } else emit("echo", value);
        }
      });
      emit("ready");
    `] },
    rows: 24, cols: 80,
    data: bytes => {
      try {
        const chunk = decoder.decode(bytes, { stream: true })
        if (text.length + chunk.length > 64 * 1024) throw new Error("PTY proof exceeded its output bound")
        text += chunk
        buffered += chunk
        for (;;) {
          const newline = buffered.indexOf("\n")
          if (newline < 0) break
          const line = buffered.slice(0, newline).trim()
          buffered = buffered.slice(newline + 1)
          if (!line.startsWith("TEND_PTY:")) continue
          const event = JSON.parse(line.slice("TEND_PTY:".length)) as Observation
          if (event.kind in events) events[event.kind as keyof typeof events].resolve(event)
        }
      } catch (error) { for (const event of Object.values(events)) event.reject(error) }
    },
    end: () => {
      ended.resolve()
      for (const event of Object.values(events)) event.reject(new Error(`PTY ended before its observation: ${text}`))
    },
  })
  try {
    const ready = await bounded(events.ready.promise, "PTY readiness")
    expect([ready.rows, ready.cols]).toEqual([24, 80])
    attachment.resize(30, 100)
    const resized = await bounded(events.winch.promise, "SIGWINCH after resize")
    expect([resized.rows, resized.cols]).toEqual([30, 100])
    expect(ready.pid).toBeGreaterThan(0)
    expect([ready.group, ready.session, ready.foreground]).toEqual([ready.pid, ready.pid, ready.pid])
    expect([resized.pid, resized.group, resized.session, resized.foreground]).toEqual([ready.pid, ready.pid, ready.pid, ready.pid])
    const nonce = crypto.randomUUID()
    attachment.write(new TextEncoder().encode(`${nonce}\n`))
    const echoed = await bounded(events.echo.promise, "input after resize")
    expect(echoed.value).toBe(nonce)
    expect([echoed.rows, echoed.cols]).toEqual([30, 100])
    attachment.write(new TextEncoder().encode("exit\n"))
    await bounded(events.bye.promise, "child exit acknowledgement")
    await bounded(ended.promise, "terminal end")
    await bounded(attachment.stop(), "child join", 6_500)
    expect(() => process.kill(ready.pid, 0)).toThrow()
  } finally { await bounded(attachment.stop(), "cleanup join", 6_500) }
}, 20_000)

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
  /* The grace runs on a test clock; the child, its signals and its reaping are real. */
  const clock = testClock()
  const process = createAttachmentPty({ sleep: clock.wait })({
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
    let stopped = false
    const stopping = process.stop()
    expect(process.stop()).toBe(stopping)
    void stopping.then(() => { stopped = true })
    /* TERM is sent and the grace armed; the child answers TERM by writing
       its marker and staying alive. */
    while (!(await Bun.file(marker).exists())) await new Promise(resolve => setImmediate(resolve))
    expect(clock.pending()).toEqual([5_000])
    await clock.advance(4_999)
    expect(stopped).toBe(false)
    expect(() => globalThis.process.kill(pid, 0)).not.toThrow()
    await clock.advance(1)
    await stopping
    expect(await readFile(marker, "utf8")).toBe("TERM")
    expect(() => globalThis.process.kill(pid, 0)).toThrow()
  } finally {
    clearTimeout(timeout)
    const cleanup = process.stop()
    await clock.advance(5_000)
    await cleanup
    await rm(directory, { recursive: true, force: true })
  }
})
