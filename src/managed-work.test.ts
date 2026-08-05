import { describe, expect, test } from "bun:test"
import { runInNewContext } from "node:vm"

import {
  createManagedWorkScope,
  MANAGED_WORK_START_ERROR,
  MANAGED_WORK_TEARDOWN_DIAGNOSTIC,
  MANAGED_WORK_TEARDOWN_ERROR,
} from "./managed-work"

const retirementError = () => new Error("retired activation")

describe("a context activation's managed-work scope", () => {
  test("an async-rejecting diagnostic cannot become an unhandled process failure", async () => {
    const moduleUrl = new URL("./managed-work.ts", import.meta.url).href
    const child = Bun.spawn(
      [
        process.execPath,
        "-e",
        [
          `import { createManagedWorkScope } from ${JSON.stringify(moduleUrl)}`,
          'const primary = new Error("primary result failure")',
          "const scope = createManagedWorkScope({",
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
