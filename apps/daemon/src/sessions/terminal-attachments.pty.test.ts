import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { expect, test } from "bun:test"
import { createAttachmentPty, createTerminalAttachments } from "./terminal-attachments"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { launchEnvironmentOf } from "../runtime/launch-environment"
import { readFile, rm } from "node:fs/promises"
import { join } from "node:path"
import { testIds } from "../test-support/ids"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const TEST_LAUNCH_ENVIRONMENT = launchEnvironmentOf({ PATH: "/usr/bin:/bin" })
const realPty = createAttachmentPty({ sleep: testClock({ startsAt: 0 }).wait, randomId: testIds(0), launchEnvironment: TEST_LAUNCH_ENVIRONMENT })
const alive = (pid: number) => { try { process.kill(pid, 0); return true } catch { return false } }

test("a command that prints and exits at once ends its attachment with all its output, while the terminal's session leader still holds the terminal", async () => {
  if (typeof Bun.Terminal !== "function") return
  const ended = Promise.withResolvers<boolean>()
  let output = ""
  const launchEnvironment = launchEnvironmentOf({ PATH: "/launch/bin:/usr/bin:/bin", TERM: "dumb", LAUNCH_ONLY: "kept", AUTHORED: "launch" })
  const attachment = createAttachmentPty({ sleep: testClock({ startsAt: 0 }).wait, randomId: testIds(0), launchEnvironment })({
    command: { argv: ["/bin/sh", "-c", `printf '%s|%s|%s|%s|%s|%s\\n' "$PATH" "$TERM" "$LAUNCH_ONLY" "$AUTHORED" "$$" "$PPID"`], env: { AUTHORED: "command" } },
    rows: 24, cols: 80,
    data: bytes => { output += new TextDecoder().decode(bytes) },
    end: () => ended.resolve(alive(Number(output.trim().split("|").at(-1)))),
  })
  try {
    const leaderHeld = await ended.promise
    const [path, term, launchOnly, authored, pid, leader] = output.trim().split("|")
    expect([path, term, launchOnly, authored]).toEqual(["/launch/bin:/usr/bin:/bin", "xterm-256color", "kept", "command"])
    expect(output).not.toContain("tend-attachment-ended")
    expect(leader).not.toBe(pid)
    expect(leaderHeld).toBe(true)
    await attachment.stop()
    expect(alive(Number(leader))).toBe(false)
  } finally { await attachment.stop() }
})

test("a real attachment's command runs in its terminal's foreground group beneath a separate session leader and receives SIGWINCH with the resized dimensions", async () => {
  if (typeof Bun.Terminal !== "function") return
  type Observation = { kind: string; pid: number; group: number; session: number; foreground: number; rows: number; cols: number; value?: string }
  const events = {
    ready: Promise.withResolvers<Observation>(),
    winch: Promise.withResolvers<Observation>(),
    echo: Promise.withResolvers<Observation>(),
  }
  for (const event of Object.values(events)) void event.promise.catch(() => undefined)
  const ended = Promise.withResolvers<void>()
  const decoder = new TextDecoder()
  let text = ""
  let buffered = ""
  const attachment = realPty({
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
          emit("echo", value);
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
    const ready = await events.ready.promise
    expect([ready.rows, ready.cols]).toEqual([24, 80])
    attachment.resize(30, 100)
    const resized = await events.winch.promise
    expect([resized.rows, resized.cols]).toEqual([30, 100])
    expect(ready.pid).toBeGreaterThan(0)
    expect(ready.foreground).toBe(ready.group)
    expect(ready.session).toBe(ready.group)
    expect(ready.session).not.toBe(ready.pid)
    expect([resized.pid, resized.group, resized.session, resized.foreground]).toEqual([ready.pid, ready.group, ready.session, ready.foreground])
    const nonce = crypto.randomUUID()
    attachment.write(new TextEncoder().encode(`${nonce}\n`))
    const echoed = await events.echo.promise
    expect(echoed.value).toBe(nonce)
    expect([echoed.rows, echoed.cols]).toEqual([30, 100])
    await attachment.stop()
    await ended.promise
    expect(() => process.kill(ready.pid, 0)).toThrow()
  } finally { await attachment.stop() }
}, 20_000)

test("the shipped runtime carries real PTY input, output and resize; older Bun refuses explicitly", async () => {
  if (typeof Bun.Terminal !== "function") {
    expect(() => realPty({ command: { argv: ["/bin/sh"] }, rows: 24, cols: 80, data() {}, end() {} })).toThrow("Bun 1.3.5")
    return
  }
  const runtime = createDaemonRuntime()
  const host = createTerminalAttachments({ scope: runtime.scope("services"), timers: testClock({ startsAt: 0 }).timers, spawn: realPty, command: async () => ({ argv: ["/bin/sh", "-c",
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

test("a real child ignoring TERM is killed with its session leader after five seconds, and stop waits for the leader to be reaped", async () => {
  if (typeof Bun.Terminal !== "function") return
  const directory = await temporary.create("tend-attachment-term-")
  const marker = join(directory, "term-observed")
  const ready = Promise.withResolvers<number>()
  let output = ""
  const clock = testClock({ startsAt: 0 })
  const process = createAttachmentPty({ sleep: clock.wait, randomId: testIds(0), launchEnvironment: TEST_LAUNCH_ENVIRONMENT })({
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
  try {
    const pid = await ready.promise
    let stopped = false
    const stopping = process.stop()
    expect(process.stop()).toBe(stopping)
    void stopping.then(() => { stopped = true })
    while (await readFile(marker, "utf8").catch(() => "") !== "TERM") await new Promise(resolve => setImmediate(resolve))
    expect(clock.pending()).toEqual([5_000])
    await clock.advance(4_999)
    expect(stopped).toBe(false)
    expect(() => globalThis.process.kill(pid, 0)).not.toThrow()
    await clock.advance(1)
    await stopping
    expect(await readFile(marker, "utf8")).toBe("TERM")
    while (alive(pid)) await new Promise(resolve => setImmediate(resolve))
  } finally {
    const cleanup = process.stop()
    await clock.advance(5_000)
    await cleanup
    await rm(directory, { recursive: true, force: true })
  }
})

test("when the daemon dies, its attachment's command gets the terminal's hangup and dies with it", async () => {
  if (typeof Bun.Terminal !== "function") return
  const daemon = Bun.spawn([process.execPath, "-e", `
    import { createAttachmentPty } from ${JSON.stringify(join(import.meta.dir, "terminal-attachments"))};
    import { launchEnvironmentOf } from ${JSON.stringify(join(import.meta.dir, "../runtime/launch-environment"))};
    createAttachmentPty({ sleep: () => new Promise(() => {}), randomId: () => "nonce", launchEnvironment: launchEnvironmentOf({ PATH: "/usr/bin:/bin" }) })({
      command: { argv: ["/bin/sh", "-c", "echo READY:$$; exec sleep 60"] },
      rows: 24, cols: 80, data: bytes => process.stdout.write(bytes), end() {},
    });
    setInterval(() => {}, 1000);
  `], { stdout: "pipe", stderr: "inherit" })
  let pid = 0
  try {
    let output = ""
    for await (const chunk of daemon.stdout) {
      output += new TextDecoder().decode(chunk)
      const match = /READY:(\d+)/.exec(output)
      if (match !== null) { pid = Number(match[1]); break }
    }
    expect(alive(pid)).toBe(true)
    daemon.kill("SIGKILL")
    await daemon.exited
    while (alive(pid)) await new Promise(resolve => setImmediate(resolve))
  } finally {
    daemon.kill("SIGKILL")
    if (pid > 0 && alive(pid)) globalThis.process.kill(pid, "SIGKILL")
  }
})
