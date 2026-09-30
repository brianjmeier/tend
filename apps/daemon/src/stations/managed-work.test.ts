import { afterEach, describe, expect, test } from "bun:test"
import { runInNewContext } from "node:vm"

import {
  createManagedWorkScope as createScope,
  MANAGED_WORK_START_ERROR,
  MANAGED_WORK_TEARDOWN_DIAGNOSTIC,
  MANAGED_WORK_TEARDOWN_ERROR,
} from "./managed-work"

import { createDaemonRuntime, type DaemonRuntime, type DaemonScope } from "../runtime/daemon-runtime"

const runtimes: DaemonRuntime[] = []
afterEach(async () => { for (const runtime of runtimes.splice(0)) await runtime.dispose() })
const createManagedWorkScope = (options: Omit<Parameters<typeof createScope>[0], "scope"> = {}) => {
  const runtime = createDaemonRuntime()
  runtimes.push(runtime)
  return createScope({ ...options, scope: runtime.scope("hosting") })
}

const retirementError = () => new Error("retired activation")

describe("a station activation's managed-work scope", () => {
  test("an async-rejecting diagnostic cannot become an unhandled process failure", async () => {
    const runtimeUrl = new URL("../runtime/daemon-runtime.ts", import.meta.url).href
    const moduleUrl = new URL("./managed-work.ts", import.meta.url).href
    const child = Bun.spawn(
      [
        process.execPath,
        "-e",
        [
          `import { createManagedWorkScope } from ${JSON.stringify(moduleUrl)}`,
          `import { createDaemonRuntime } from ${JSON.stringify(runtimeUrl)}`,
          "const runtime = createDaemonRuntime()",
          'const primary = new Error("primary result failure")',
          "const scope = createManagedWorkScope({ scope: runtime.scope(\"hosting\"),",
          '  diagnose: async () => { throw new Error("arbitrary sink failure") },',
          "})",
          "try {",
          "  await scope.manage(() => ({",
          "    result: Promise.reject(primary),",
          '    teardown: () => Promise.reject(new Error("private teardown detail")),',
          "  }))",
          "} catch (error) {",
          "  if (error !== primary) throw error",
          "}",
          "await runtime.dispose()",
          "await Bun.sleep(10)",
          'console.log("probe completed")',
        ].join("\n"),
      ],
      { stdout: "pipe", stderr: "pipe" },
    )
    const [exitCode, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ])

    expect(exitCode, stderr).toBe(0)
    expect(stdout).toBe("probe completed\n")
    expect(stderr).toBe("")
  })

  test("a never-settling diagnostic cannot delay the primary result or retirement drain", async () => {
    const never = new Promise<never>(() => {})
    const primary = new Error("primary result failure")
    const rejectedScope = createManagedWorkScope({ diagnose: () => never })

    await expect(
      rejectedScope.manage(() => ({
        result: Promise.reject(primary),
        teardown: () => Promise.reject(new Error("cleanup failed")),
      })),
    ).rejects.toBe(primary)

    const retiredScope = createManagedWorkScope({ diagnose: () => never })
    const retired = retirementError()
    const managed = retiredScope.manage(() => ({
      result: new Promise<never>(() => {}),
      teardown: () => Promise.reject(new Error("cleanup failed")),
    }))
    await retiredScope.retire(retired)
    await expect(managed).rejects.toBe(retired)
  })

  test("assimilates a cross-realm result Promise and rejects an async start", async () => {
    const scope = createManagedWorkScope()
    const crossRealm = runInNewContext("Promise.resolve(42)") as Promise<number>

    await expect(
      scope.manage(() => ({ result: crossRealm, teardown: () => {} })),
    ).resolves.toBe(42)

    let lateTeardown = false
    await expect(
      scope.manage((async () => ({
        result: Promise.resolve(1),
        teardown: () => {
          lateTeardown = true
        },
      })) as never),
    ).rejects.toThrow(MANAGED_WORK_START_ERROR)
    await Promise.resolve()
    expect(lateTeardown).toBe(false)
  })

  test("a fulfilled result rejects speakably when teardown throws", async () => {
    const diagnostics: string[] = []
    const scope = createManagedWorkScope({ diagnose: (line) => diagnostics.push(line) })

    await expect(
      scope.manage(() => ({
        result: Promise.resolve("incorrect success"),
        teardown: () => {
          throw new Error("credential-bearing cleanup detail")
        },
      })),
    ).rejects.toThrow(MANAGED_WORK_TEARDOWN_ERROR)
    expect(diagnostics).toEqual([])
  })

  test("a rejected result stays primary and diagnoses teardown secondarily", async () => {
    const primary = new Error("primary result failure")
    const diagnostics: string[] = []
    const scope = createManagedWorkScope({ diagnose: (line) => diagnostics.push(line) })

    await expect(
      scope.manage(() => ({
        result: Promise.reject(primary),
        teardown: () => Promise.reject(new Error("secret cleanup detail")),
      })),
    ).rejects.toBe(primary)
    expect(diagnostics).toEqual([MANAGED_WORK_TEARDOWN_DIAGNOSTIC])
    expect(diagnostics.join(" ")).not.toContain("secret")

    const scopeWithBrokenDiagnostic = createManagedWorkScope({
      diagnose: () => {
        throw new Error("diagnostic sink failed")
      },
    })
    await expect(
      scopeWithBrokenDiagnostic.manage(() => ({
        result: Promise.reject(primary),
        teardown: () => Promise.reject(new Error("cleanup failed")),
      })),
    ).rejects.toBe(primary)
  })

  test("retirement closes admission synchronously and stays primary over teardown failure", async () => {
    const diagnostics: string[] = []
    const scope = createManagedWorkScope({ diagnose: (line) => diagnostics.push(line) })
    let teardownCalls = 0
    const managed = scope.manage(() => ({
      result: new Promise<never>(() => {}),
      teardown: () => {
        teardownCalls += 1
        throw new Error("private teardown detail")
      },
    }))
    const retired = retirementError()
    const draining = scope.retire(retired)
    let lateStart = false

    await expect(
      scope.manage(() => {
        lateStart = true
        return { result: Promise.resolve(1), teardown: () => {} }
      }),
    ).rejects.toBe(retired)
    await expect(managed).rejects.toBe(retired)
    await draining
    expect(lateStart).toBe(false)
    expect(teardownCalls).toBe(1)
    expect(diagnostics).toEqual([MANAGED_WORK_TEARDOWN_DIAGNOSTIC])
    expect(diagnostics.join(" ")).not.toContain("private")
  })

  test("a hung teardown is bounded and cannot be invoked twice by a result/retire race", async () => {
    let fireTimeout: (() => void) | undefined
    const diagnostics: string[] = []
    const scope = createManagedWorkScope({
      timeoutMs: 5_000,
      timers: {
        setTimeout: (callback) => {
          fireTimeout = callback
          return callback
        },
        clearTimeout: () => {},
      },
      diagnose: (line) => diagnostics.push(line),
    })
    let teardownCalls = 0
    const managed = scope.manage(() => ({
      result: Promise.resolve("done"),
      teardown: () => {
        teardownCalls += 1
        return new Promise<void>(() => {})
      },
    }))

    while (fireTimeout === undefined) await Promise.resolve()
    const draining = scope.retire(retirementError())
    fireTimeout()

    await expect(managed).rejects.toThrow(MANAGED_WORK_TEARDOWN_ERROR)
    await draining
    expect(teardownCalls).toBe(1)
    expect(diagnostics).toEqual([])
  })

  test("multiple and nested registrations retire independently", async () => {
    const scope = createManagedWorkScope()
    const teardowns: string[] = []
    const outer = scope.manage(() => ({
      result: scope.manage(() => ({
        result: new Promise<never>(() => {}),
        teardown: () => {
          teardowns.push("inner")
        },
      })),
      teardown: () => {
        teardowns.push("outer")
      },
    }))
    const sibling = scope.manage(() => ({
      result: new Promise<never>(() => {}),
      teardown: () => {
        teardowns.push("sibling")
      },
    }))
    const retired = retirementError()

    await scope.retire(retired)
    await expect(outer).rejects.toBe(retired)
    await expect(sibling).rejects.toBe(retired)
    expect(teardowns.sort()).toEqual(["inner", "outer", "sibling"])
  })

  test("retirement re-entering a synchronous start still owns its returned teardown", async () => {
    const scope = createManagedWorkScope()
    const retired = retirementError()
    let retirement!: Promise<void>
    let teardownCalls = 0

    const managed = scope.manage(() => {
      retirement = scope.retire(retired)
      return {
        result: new Promise<never>(() => {}),
        teardown: () => {
          teardownCalls += 1
        },
      }
    })

    await expect(managed).rejects.toBe(retired)
    await retirement
    expect(teardownCalls).toBe(1)
  })
})


test("parent retirement owns a start before it can reenter and preserves its returned teardown", async () => {
  const runtime = createDaemonRuntime()
  runtimes.push(runtime)
  const owner = runtime.scope("hosting")
  const retired = retirementError()
  const scope = createScope({ scope: owner, retirementError: retired })
  let drain!: Promise<void>
  let calls = 0
  const managed = scope.manage(() => {
    drain = owner.close()
    return { result: new Promise<never>(() => {}), teardown: () => { calls++ } }
  })
  expect(calls).toBe(1)
  await drain
  await expect(managed).rejects.toBe(retired)
  let started = false
  await expect(scope.manage(() => { started = true; throw new Error("late") })).rejects.toBe(retired)
  expect(started).toBe(false)
})

test("teardown reentry observes the same retirement promise", async () => {
  const scope = createManagedWorkScope()
  const retired = retirementError()
  let nested!: Promise<void>
  const managed = scope.manage(() => ({ result: new Promise<never>(() => {}), teardown: () => { nested = scope.retire(retired) } }))
  const drain = scope.retire(retired)
  expect(nested).toBe(drain)
  await drain
  await expect(managed).rejects.toBe(retired)
})

test("a throwing start releases its preowned slot after reentrant retirement", async () => {
  const scope = createManagedWorkScope()
  const primary = new Error("start failed")
  let drain!: Promise<void>
  await expect(scope.manage(() => { drain = scope.retire(retirementError()); throw primary })).rejects.toBe(primary)
  await drain
})

test("root disposal joins a hung teardown only until the clock bound", async () => {
  const runtime = createDaemonRuntime()
  runtimes.push(runtime)
  let fire!: () => void
  let rejectCleanup!: (error: Error) => void
  let cleared = 0
  let calls = 0
  const retired = retirementError()
  const scope = createScope({
    scope: runtime.scope("hosting"), retirementError: retired,
    timers: { setTimeout: (callback, delayMs) => { expect(delayMs).toBe(5_000); fire = callback; return callback }, clearTimeout: () => { cleared++ } },
    diagnose: () => {},
  })
  const managed = scope.manage(() => ({
    result: new Promise<never>(() => {}),
    teardown: () => { calls++; return new Promise<void>((_, reject) => { rejectCleanup = reject }) },
  }))
  let stopped = false
  const drain = runtime.dispose().then(() => { stopped = true })
  while (fire === undefined) await Promise.resolve()
  expect(calls).toBe(1)
  expect(stopped).toBe(false)
  fire()
  await drain
  await expect(managed).rejects.toBe(retired)
  expect(cleared).toBe(0) // The winning timer fired; only a losing timer needs cancellation.
  rejectCleanup(new Error("late private cleanup rejection"))
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(calls).toBe(1)
})

test("retirement wins over a result not yet observed", async () => {
  let finish!: (value: string) => void
  let calls = 0
  const scope = createManagedWorkScope()
  const managed = scope.manage(() => ({
    result: new Promise<string>(resolve => { finish = resolve }),
    teardown: () => { calls++ },
  }))
  const retired = retirementError()
  const drain = scope.retire(retired)
  finish("too late")
  await drain
  await expect(managed).rejects.toBe(retired)
  expect(calls).toBe(1)
})

test("an earlier ancestor cleanup cannot admit managed work in a later descendant", async () => {
  const runtime = createDaemonRuntime()
  runtimes.push(runtime)
  const parent = runtime.scope("hosting")
  let scope!: ReturnType<typeof createScope>
  let late!: Promise<unknown>
  let started = false
  parent.own(() => { late = scope.manage(() => { started = true; throw new Error("late start") }) })
  const retired = retirementError()
  scope = createScope({ scope: parent.child(), retirementError: retired })
  await parent.close()
  await expect(late).rejects.toBe(retired)
  expect(started).toBe(false)
})


test("completed cleanup cancels the outstanding foreign timer", async () => {
  let fire: (() => void) | undefined
  let release!: () => void
  let cleared = 0
  const scope = createManagedWorkScope({ timers: {
    setTimeout: callback => { fire = callback; return callback },
    clearTimeout: handle => { expect(handle).toBe(fire); cleared++ },
  } })
  const managed = scope.manage(() => ({ result: Promise.resolve(42), teardown: () => new Promise<void>(resolve => { release = resolve }) }))
  while (fire === undefined) await Promise.resolve()
  release()
  await expect(managed).resolves.toBe(42)
  expect(cleared).toBe(1)
})


test("completed managed jobs detach while their activation remains open", async () => {
  const runtime = createDaemonRuntime()
  runtimes.push(runtime)
  const parent = runtime.scope("hosting")
  /* The activation's scope, delegating to the real one and keeping the
     child the managed-work scope takes from it. */
  const children: DaemonScope[] = []
  const recording: DaemonScope = {
    child: (closeAdmission, beforeDrain) => { const child = parent.child(closeAdmission, beforeDrain); children.push(child); return child },
    own: stop => parent.own(stop),
    runFork: (effect, closeAdmission) => parent.runFork(effect, closeAdmission),
    close: () => parent.close(),
    get activeChildren() { return parent.activeChildren },
    get accepting() { return parent.accepting },
  }
  const scope = createScope({ scope: recording })
  expect(children).toHaveLength(1)
  const owner = children[0]!
  for (let index = 0; index < 100; index++) {
    await expect(scope.manage(() => ({ result: Promise.resolve(index), teardown: () => {} }))).resolves.toBe(index)
  }
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(owner.accepting).toBe(true)
  expect(owner.activeChildren).toBe(0)
})

test("the production Effect clock bounds foreign cleanup without a timer adapter", async () => {
  const scope = createManagedWorkScope({ timeoutMs: 5 })
  await expect(scope.manage(() => ({
    result: Promise.resolve("done"), teardown: () => new Promise<void>(() => {}),
  }))).rejects.toThrow(MANAGED_WORK_TEARDOWN_ERROR)
  await scope.retire(retirementError())
})

test("invalid starts observe returned Promise rejection without executing unrelated thenables", async () => {
  const moduleUrl = new URL("./managed-work.ts", import.meta.url).href
  const runtimeUrl = new URL("../runtime/daemon-runtime.ts", import.meta.url).href
  const child = Bun.spawn([process.execPath, "-e", [
    `import { createManagedWorkScope, MANAGED_WORK_START_ERROR } from ${JSON.stringify(moduleUrl)}`,
    `import { createDaemonRuntime } from ${JSON.stringify(runtimeUrl)}`,
    'import { runInNewContext } from "node:vm"',
    'import assert from "node:assert/strict"',
    'const runtime = createDaemonRuntime()',
    'const scope = createManagedWorkScope({ scope: runtime.scope("hosting") })',
    'const primary = new Error("teardown getter failed")',
    'let thenCalls = 0',
    'for (const start of [',
    '  async () => { throw new Error("async start rejection") },',
    '  () => runInNewContext("Promise.reject(new Error(\\"foreign start rejection\\"))"),',
    '  () => ({ result: Promise.reject(new Error("malformed result rejection")), teardown: undefined }),',
    '  () => ({ then: () => { thenCalls++; throw new Error("unrelated thenable") } }),',
    '  () => new Promise(() => {}),',
    ']) {',
    '  await assert.rejects(scope.manage(start), { message: MANAGED_WORK_START_ERROR })',
    '}',
    'await assert.rejects(scope.manage(() => ({ result: Promise.reject(new Error("result after getter failure")), get teardown() { throw primary } })), error => error === primary)',
    'assert.equal(thenCalls, 0)',
    'await scope.retire(new Error("done"))',
    'await runtime.dispose()',
    'await Bun.sleep(10)',
    'console.log("invalid starts stayed observed")',
  ].join("\n")], { stdout: "pipe", stderr: "pipe" })
  const [exitCode, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
  expect(exitCode, stderr).toBe(0)
  expect(stdout).toBe("invalid starts stayed observed\n")
  expect(stderr).toBe("")
})
