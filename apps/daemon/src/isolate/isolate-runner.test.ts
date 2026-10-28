import { describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"

import type { Timers } from "../runtime/timers"
import type { IsolateApi, IsolateRunInput } from "../../../../packages/tend/src/isolate"
import { ISOLATE_API_CALLS, ISOLATE_MESSAGE_CHARACTERS } from "../../../../packages/tend/src/isolate"
import { cpuSecondsOf, createIsolateRunner, ISOLATE_DATA_KIB, spawnIsolate } from "./isolate-runner"
import { isolateCommand } from "./isolate-command"

const heldTimers = () => {
  const armed: { callback: () => void; delayMs: number }[] = []
  const timers: Timers = {
    setTimeout: (callback, delayMs) => { armed.push({ callback, delayMs }); return armed.length },
    clearTimeout: () => {},
  }
  return { timers, fire: () => { for (const { callback } of armed) callback() }, armed }
}

const runnerWith = (timers: Timers) => createIsolateRunner({ spawn: spawnIsolate, command: isolateCommand(), timers })

const run = (source: string, api: IsolateApi = {}, timers: Timers = heldTimers().timers) =>
  runnerWith(timers).start({ source, api, timeoutMs: 5_000 } satisfies IsolateRunInput).answer

describe("the isolate runs a source string apart from the daemon", () => {
  test("a source returns JSON through the answer, and api calls reach the caller's handlers and return to the code", async () => {
    const heard: unknown[] = []
    const answer = await run(
      `const first = await api.add(2, 3); api.log("first " + first); const echoed = await api.echo({ nested: [1, "two"] }); return { first, echoed, now: await api.now() }`,
      {
        add: ([a, b]) => (a as number) + (b as number),
        log: ([line]) => { heard.push(line) },
        echo: async ([value]) => value,
        now: () => 1_700_000_000_000,
      },
    )
    expect(answer).toEqual({ kind: "returned", value: { first: 5, echoed: { nested: [1, "two"] }, now: 1_700_000_000_000 } })
    expect(heard).toEqual(["first 5"])
  })

  test("a handler's refusal rejects the call inside the code with its message, and a throw in the code is its answer", async () => {
    const answer = await run(
      `try { await api.run(["rm", "-rf", "/"]) } catch (error) { throw new Error("caught: " + error.message) }`,
      { run: async () => { throw new Error("The gate refused rm.") } },
    )
    expect(answer).toEqual({ kind: "threw", message: "caught: The gate refused rm." })
  })

  test("a name the caller did not hand in is not on api, and a source that does not parse is a throw", async () => {
    expect(await run(`return typeof api.run + "/" + Object.keys(api).join(",")`, { log: () => {} })).toEqual({ kind: "returned", value: "undefined/log" })
    expect(await run(`return (`)).toMatchObject({ kind: "threw" })
  })

  test("nothing returned answers null, and an answer that is not JSON is a throw that says so", async () => {
    expect(await run(`api.log("x")`, { log: () => {} })).toEqual({ kind: "returned", value: null })
    expect(await run(`return 10n`)).toMatchObject({ kind: "threw", message: expect.stringContaining("not JSON") })
  })
})

describe("the isolate reaches nothing but api", () => {
  const PROBES: Readonly<Record<string, string>> = {
    "computed constructor key": `return api.log["con" + "structor"]("return typeof process + typeof Bun + typeof fetch")()`,
    "constructor of a thrown error": `try { null.x } catch (error) { return error["constr" + "uctor"]["constr" + "uctor"]("return typeof process")() }`,
    "async constructor": `return await (async () => {})["constr" + "uctor"]("return typeof process + typeof Bun")()`,
    "Function": `return Function("return typeof process + typeof Bun + typeof require")()`,
    "this and globalThis": `return [typeof this, typeof globalThis.process, typeof globalThis.Bun, typeof globalThis.require].join(",")`,
    "process": `return typeof process`,
    "Bun": `return typeof Bun`,
    "fetch and sockets": `return [typeof fetch, typeof WebSocket, typeof XMLHttpRequest, typeof Worker].join(",")`,
    "require": `return typeof require`,
    "a shadow realm": `return typeof ShadowRealm`,
    "console": `return typeof console`,
  }

  for (const [name, source] of Object.entries(PROBES)) {
    test(`${name} finds no host`, async () => {
      const answer = await run(source, { log: () => {} })
      expect(answer.kind).toBe("returned")
      expect(answer.kind === "returned" && String(answer.value)).not.toMatch(/object|function/)
    })
  }

  test("a dynamic import is refused, by name or through Function", async () => {
    expect(await run(`await import("node:fs"); return "reached"`)).toMatchObject({ kind: "threw" })
    expect(await run(`await Function("return import('node:child_process')")(); return "reached"`)).toMatchObject({ kind: "threw" })
    expect(await run(`import fs from "node:fs"; return "reached"`)).toMatchObject({ kind: "threw" })
  })

  test("no escape writes a file on the host", async () => {
    const canary = join(tmpdir(), `tend-isolate-canary-${crypto.randomUUID()}`)
    const tries = [
      `Function("return process")().mainModule`,
      `api.log["con" + "structor"]("return Bun")().write(${JSON.stringify(canary)}, "x")`,
      `api.log["con" + "structor"]("return require")()("node:fs").writeFileSync(${JSON.stringify(canary)}, "x")`,
      `new (Function("return ShadowRealm")())().evaluate("Bun.write(" + ${JSON.stringify(JSON.stringify(canary))} + ", 'x')")`,
    ]
    for (const attempt of tries) await run(`try { await ${attempt} } catch {} return null`, { log: () => {} })
    expect(existsSync(canary)).toBe(false)
  })
})

describe("the isolate is bounded", () => {
  test("a run that passes its time is killed and answers timed out", async () => {
    const held = heldTimers()
    const running = runnerWith(held.timers).start({ source: `await api.ready(); while (true) {}`, api: { ready: () => { held.fire() } }, timeoutMs: 250 })
    expect(await running.answer).toEqual({ kind: "timed-out", reason: "The run passed its 250 ms and was stopped." })
    expect(held.armed.map(({ delayMs }) => delayMs)).toEqual([250])
  })

  test("an oversized answer is cut with a reason", async () => {
    expect(await run(`return "x".repeat(${ISOLATE_MESSAGE_CHARACTERS})`)).toEqual({
      kind: "cut",
      reason: `A message from the run passed ${ISOLATE_MESSAGE_CHARACTERS} characters and was cut.`,
    })
  })

  test("stop kills a run in flight; its answer says it was stopped", async () => {
    const started = Promise.withResolvers<void>()
    const running = runnerWith(heldTimers().timers).start({ source: `await api.ready(); await new Promise(() => {})`, api: { ready: () => started.resolve() }, timeoutMs: 5_000 })
    await started.promise
    await running.stop()
    expect(await running.answer).toEqual({ kind: "stopped", reason: "The run was stopped before it answered." })
  })

  test("the child the runner starts holds an empty environment at the root, whatever the daemon holds", async () => {
    const heard: { command: readonly string[]; env: Readonly<Record<string, string>>; cwd: string }[] = []
    const spawn: typeof spawnIsolate = (command, options) => {
      heard.push({ command, ...options })
      return spawnIsolate(command, options)
    }
    await createIsolateRunner({ spawn, command: isolateCommand(), timers: heldTimers().timers }).start({ source: "return 1", api: {}, timeoutMs: 1_000 }).answer
    expect(heard).toEqual([{ command: ["/bin/sh", "-c", 'ulimit -d "$2" 2>/dev/null; ulimit -t "$1" && shift 2 && exec "$@"', "isolate", "2", String(ISOLATE_DATA_KIB), ...isolateCommand()], env: {}, cwd: "/" }])
    const child = spawnIsolate([process.execPath, "-e", "process.stdout.write(JSON.stringify({ env: process.env, cwd: process.cwd() }))"], { env: {}, cwd: "/" })
    expect(JSON.parse(await new Response(child.stdout).text())).toEqual({ env: {}, cwd: "/" })
  })

  test("a child that dies before answering is a crash that carries what it said", async () => {
    const dying = createIsolateRunner({ spawn: spawnIsolate, command: [process.execPath, "-e", "console.error('the realm broke'); process.exit(3)"], timers: heldTimers().timers })
    expect(await dying.start({ source: "return 1", api: {}, timeoutMs: 1_000 }).answer).toEqual({ kind: "crashed", reason: "The run stopped (exit 3) before it answered: the realm broke" })
    const babbling = createIsolateRunner({ spawn: spawnIsolate, command: [process.execPath, "-e", "console.log('hello'); setInterval(() => {}, 1000)"], timers: heldTimers().timers })
    expect(await babbling.start({ source: "return 1", api: {}, timeoutMs: 1_000 }).answer).toEqual({ kind: "crashed", reason: "The run sent a message Tend cannot read." })
  })

  test("a run that calls api past its budget is cut, awaited or not", async () => {
    let answered = 0
    const api = { log: () => { answered += 1 } }
    const cut = { kind: "cut", reason: `The run made more than ${ISOLATE_API_CALLS} api calls and was cut.` } as const
    expect(await run(`for (;;) await api.log()`, api)).toEqual(cut)
    expect(answered).toBe(ISOLATE_API_CALLS)
    expect(await run(`for (;;) api.log()`, api)).toEqual(cut)
  })

  test("a handler still working when its run ends sees the abort, whether the run timed out, was stopped, or answered without waiting", async () => {
    const pendingUntilAbort = () => {
      const started = Promise.withResolvers<void>()
      const heard = Promise.withResolvers<string>()
      const wait = (_args: readonly unknown[], { signal }: { signal: AbortSignal }) => {
        started.resolve()
        return new Promise((resolve) => signal.addEventListener("abort", () => {
          heard.resolve(String((signal.reason as Error).message))
          resolve(null)
        }))
      }
      return { started: started.promise, heard: heard.promise, wait }
    }

    const held = heldTimers()
    const timing = pendingUntilAbort()
    const timed = runnerWith(held.timers).start({ source: `await api.wait()`, api: { wait: timing.wait }, timeoutMs: 250 })
    await timing.started
    held.fire()
    expect(await timed.answer).toMatchObject({ kind: "timed-out" })
    expect(await timing.heard).toBe("The run passed its 250 ms and was stopped.")

    const stopping = pendingUntilAbort()
    const stopped = runnerWith(heldTimers().timers).start({ source: `await api.wait()`, api: { wait: stopping.wait }, timeoutMs: 5_000 })
    await stopping.started
    await stopped.stop()
    expect(await stopping.heard).toBe("The run was stopped before it answered.")

    const leaving = pendingUntilAbort()
    expect(await run(`api.wait(); return 1`, { wait: leaving.wait })).toEqual({ kind: "returned", value: 1 })
    expect(await leaving.heard).toBe("The run answered.")
  })

  test("a busy child ends on its own once its CPU time is spent, though the daemon that started it is gone, however long a loaded machine takes to give it that time", async () => {
    const children: Bun.Subprocess<"pipe", "pipe", "pipe">[] = []
    const orphaning: typeof spawnIsolate = (command, options) => {
      const child = Bun.spawn([...command], { env: { ...options.env }, cwd: options.cwd, stdin: "pipe", stdout: "pipe", stderr: "pipe" })
      children.push(child)
      return { stdin: child.stdin, stdout: child.stdout, stderr: child.stderr, exited: child.exited, kill: () => {} }
    }
    const busy = createIsolateRunner({ spawn: orphaning, command: isolateCommand(), timers: heldTimers().timers })
      .start({ source: `api.ready(); while (true) {}`, api: { ready: () => { children[0]!.stdin.end() } }, timeoutMs: 250 })
    expect(cpuSecondsOf(250)).toBe(2)
    await children[0]!.exited
    expect(["SIGXCPU", "SIGKILL"]).toContain(children[0]!.signalCode!)
    const cpuSeconds = Number(children[0]!.resourceUsage()!.cpuTime.total) / 1_000_000
    expect(cpuSeconds).toBeGreaterThanOrEqual(cpuSecondsOf(250) - 0.1)
    expect(cpuSeconds).toBeLessThan(cpuSecondsOf(250) + 1)
    expect(await busy.answer).toMatchObject({ kind: "crashed" })
  }, 300_000)

  test.if(process.platform === "linux")("a run that holds more memory than its bound fails where the kernel enforces it", async () => {
    const answer = await run(`const held = []; for (let i = 0; i < 12; i++) held.push(new Uint8Array(128 * 1024 * 1024).fill(1)); return held.length`)
    expect(answer.kind).not.toBe("returned")
  }, 10_000)

  test("a caller's mistakes are refused before anything runs", () => {
    const runner = runnerWith(heldTimers().timers)
    expect(() => runner.start({ source: "return 1", api: {}, timeoutMs: 0 })).toThrow("timeoutMs")
    expect(() => runner.start({ source: "return 1", api: { "not a name": () => {} }, timeoutMs: 1_000 })).toThrow("not a name")
    expect(() => runner.start({ source: "x".repeat(256 * 1024 + 1), api: {}, timeoutMs: 1_000 })).toThrow("256 KiB")
  })
})
