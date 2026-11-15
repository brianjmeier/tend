import { describe, expect, test } from "bun:test"

import {
  checkErrorModel,
  checkRuntimeOwnership,
  collectDaemonSources,
  errorModelAllowances,
  pendingOwners,
  standaloneRuntimes,
  type ErrorModelAllowance,
  type RuntimeOwnershipAllowance,
} from "./check-runtime-ownership"

const source = (path: string, text: string) => ({ path, text })
const noAllowances: RuntimeOwnershipAllowance[] = []

describe("check-runtime-ownership", () => {
  test("refuses a daemon file outside runtime/ that runs on its own Effect runtime", () => {
    const fixture = source("apps/daemon/src/sessions/rogue.ts", [
      'import { Effect } from "effect"',
      "export const rogue = () => Effect.runPromise(Effect.succeed(1))",
    ].join("\n"))
    expect(checkRuntimeOwnership([fixture], noAllowances)).toEqual([
      "apps/daemon/src/sessions/rogue.ts:2: Effect.runPromise creates its own Effect runtime; take a scope from the daemon runtime instead",
    ])
  })

  test("refuses detached background work and names it as such", () => {
    const fixture = source("apps/daemon/src/phone/rogue.ts", [
      'import { Effect } from "effect"',
      "export const fire = () => { Effect.runFork(Effect.void); Effect.forkDaemon(Effect.void) }",
    ].join("\n"))
    expect(checkRuntimeOwnership([fixture], noAllowances)).toEqual([
      "apps/daemon/src/phone/rogue.ts:2: Effect.runFork detaches background work outside a scope; take a scope from the daemon runtime instead",
      "apps/daemon/src/phone/rogue.ts:2: Effect.forkDaemon detaches background work outside a scope; take a scope from the daemon runtime instead",
    ])
  })

  test("resolves aliased, namespaced and member imports of the effect modules", () => {
    const fixture = source("apps/daemon/src/machines/rogue.ts", [
      'import { Effect as E, ManagedRuntime } from "effect"',
      'import * as Rt from "effect/Runtime"',
      'import { toRuntime } from "effect/Layer"',
      'import { createDaemonRuntime as make } from "../runtime/daemon-runtime"',
      "export const a = () => E.runSync(E.void)",
      "export const b = ManagedRuntime.make(undefined as never)",
      "export const c = Rt.runFork(Rt.defaultRuntime)",
      "export const d = toRuntime",
      "export const e = make()",
    ].join("\n"))
    expect(checkRuntimeOwnership([fixture], noAllowances).map((line) => line.split(";")[0])).toEqual([
      "apps/daemon/src/machines/rogue.ts:5: Effect.runSync creates its own Effect runtime",
      "apps/daemon/src/machines/rogue.ts:6: ManagedRuntime.make creates its own Effect runtime",
      "apps/daemon/src/machines/rogue.ts:7: Runtime.runFork detaches background work outside a scope",
      "apps/daemon/src/machines/rogue.ts:7: Runtime.defaultRuntime creates its own Effect runtime",
      "apps/daemon/src/machines/rogue.ts:8: Layer.toRuntime creates its own Effect runtime",
      "apps/daemon/src/machines/rogue.ts:9: createDaemonRuntime creates its own Effect runtime",
    ])
  })

  test("the runtime owner directory and scoped runtime use are not violations", () => {
    const owner = source("apps/daemon/src/runtime/own.ts", [
      'import { Effect } from "effect"',
      "export const runtime = Effect.runSync(Effect.runtime<never>())",
    ].join("\n"))
    const scoped = source("apps/daemon/src/stations/fine.ts", [
      'import { Effect } from "effect"',
      'import type { DaemonScope } from "../runtime/daemon-runtime"',
      "export const start = (scope: DaemonScope) => scope.runFork(Effect.void)",
      "const Runtime = { runFork: (x: unknown) => x }",
      "export const local = Runtime.runFork(1)",
    ].join("\n"))
    expect(checkRuntimeOwnership([owner, scoped], noAllowances)).toEqual([])
  })

  test("an allowance permits exactly its patterns, must still match, and must name a checked file", () => {
    const maintenance = source("apps/daemon/src/machines/maintenance.ts", [
      'import { Effect } from "effect"',
      'import { createDaemonRuntime } from "../runtime/daemon-runtime"',
      "export const run = () => { const runtime = createDaemonRuntime(); return runtime }",
    ].join("\n"))
    const allowance: RuntimeOwnershipAllowance = {
      file: "apps/daemon/src/machines/maintenance.ts", allow: ["createDaemonRuntime"], reason: "standalone maintenance runtime",
    }
    expect(checkRuntimeOwnership([maintenance], [allowance])).toEqual([])

    const widened = source(maintenance.path, `${maintenance.text}\nexport const extra = Effect.runSync(Effect.void)`)
    expect(checkRuntimeOwnership([widened], [allowance])).toEqual([
      "apps/daemon/src/machines/maintenance.ts:4: Effect.runSync creates its own Effect runtime; take a scope from the daemon runtime instead",
    ])

    const migrated = source(maintenance.path, 'import type { DaemonScope } from "../runtime/daemon-runtime"\nexport const run = (scope: DaemonScope) => scope')
    expect(checkRuntimeOwnership([migrated], [allowance])).toEqual([
      "apps/daemon/src/machines/maintenance.ts: stale allowance for createDaemonRuntime; remove it from tooling/check-runtime-ownership.ts",
    ])

    expect(checkRuntimeOwnership([], [allowance])).toEqual([
      "apps/daemon/src/machines/maintenance.ts: allowance names a daemon source that was not checked; remove or correct it",
    ])
  })

  test("every recorded allowance carries an inventory justification", () => {
    for (const allowance of [...standaloneRuntimes, ...pendingOwners]) {
      expect(allowance.reason.length).toBeGreaterThan(20)
      expect(allowance.allow.length).toBeGreaterThan(0)
    }
    expect(standaloneRuntimes.map((allowance) => allowance.file)).toEqual([
      "apps/daemon/src/bootstrap/daemon-sidecar.ts",
      "apps/daemon/src/bootstrap/phone-probe-entry.ts",
      "apps/daemon/src/machines/remote-user-service-upgrade.ts",
      "next/apps/daemon/src/main.ts",
    ])
  })

  test("the daemon tree passes the gate", async () => {
    const sources = await collectDaemonSources()
    expect(sources.length).toBeGreaterThan(50)
    expect(sources.some((entry) => entry.path.includes(".test."))).toBe(false)
    expect(checkRuntimeOwnership(sources)).toEqual([])
  })
})

describe("error model rules (CS-02)", () => {
  const scoped = (body: string, path = "apps/daemon/src/sessions/site.ts") => source(path, [
    'import { Effect } from "effect"',
    'import type { DaemonScope } from "../runtime/daemon-runtime"',
    "declare const scope: DaemonScope",
    "declare const owner: { close(): Promise<void>; retire(): Promise<void>; stop(): Promise<void> }",
    "declare const report: (message: string, error: unknown) => void",
    "declare const work: () => Promise<void>",
    body,
  ].join("\n"))
  const firstLine = 7

  describe("rule A: a scope close, retire or stop is never silenced", () => {
    test("refuses a bare void drain and a no-op catch on a drain, naming the line", () => {
      const fixture = scoped([
        "export const a = () => { void scope.close() }",
        "export const b = () => { void owner.retire().catch(() => undefined) }",
        "export const c = async () => { await owner.stop().catch(() => {}) }",
        "export const d = () => { void work().then(() => scope.close()).catch(() => undefined) }",
      ].join("\n"))
      expect(checkErrorModel([fixture], [])).toEqual([
        `apps/daemon/src/sessions/site.ts:${firstLine}: a scope close/retire/stop is silenced (rule A); report its failure to the owner's reporter`,
        `apps/daemon/src/sessions/site.ts:${firstLine + 1}: a scope close/retire/stop is silenced (rule A); report its failure to the owner's reporter`,
        `apps/daemon/src/sessions/site.ts:${firstLine + 2}: a scope close/retire/stop is silenced (rule A); report its failure to the owner's reporter`,
        `apps/daemon/src/sessions/site.ts:${firstLine + 3}: a scope close/retire/stop is silenced (rule A); report its failure to the owner's reporter`,
      ])
    })

    test("a drain inside a promise combinator is judged by the combinator's chain", () => {
      const fixture = scoped([
        "export const a = async () => { await Promise.all([scope.close(), owner.stop()]).catch(() => undefined) }",
        "export const b = () => { void Promise.allSettled([owner.retire()]) }",
        "export const c = () => { void Promise.all([scope.close()]).catch(error => report('close', error)) }",
        "export const d = async () => { const results = await Promise.allSettled([scope.close()]); return results }",
      ].join("\n"))
      expect(checkErrorModel([fixture], [])).toEqual([
        `apps/daemon/src/sessions/site.ts:${firstLine}: a scope close/retire/stop is silenced (rule A); report its failure to the owner's reporter`,
        `apps/daemon/src/sessions/site.ts:${firstLine}: a scope close/retire/stop is silenced (rule A); report its failure to the owner's reporter`,
        `apps/daemon/src/sessions/site.ts:${firstLine + 1}: a scope close/retire/stop is silenced (rule A); report its failure to the owner's reporter`,
      ])
    })

    test("a drain that reports, or one joined inside catch/finally under a primary error, is owned", () => {
      const fixture = scoped([
        "export const a = () => { void scope.close().catch(error => report('[tend] close failed', error)) }",
        "export const b = () => { void owner.retire().then(() => undefined, error => report('retire', error)) }",
        "export const c = async () => { try { await work() } finally { await owner.close().catch(() => undefined) } }",
        "export const d = async () => { try { await work() } catch (error) { void scope.close(); throw error } }",
        "export const e = () => scope.close()",
        "export const f = async () => { await owner.stop() }",
      ].join("\n"))
      expect(checkErrorModel([fixture], [])).toEqual([])
    })
  })

  describe("rule B: a bare void call is owned", () => {
    test("refuses a bare void call, a no-op catch on a call, and a one-armed then", () => {
      const fixture = scoped([
        "export const a = () => { void work() }",
        "export const b = () => { void work().catch(() => undefined) }",
        "export const c = () => { void work().then(() => undefined) }",
      ].join("\n"))
      expect(checkErrorModel([fixture], [])).toEqual([
        `apps/daemon/src/sessions/site.ts:${firstLine}: a bare void call has no owner for its rejection (rule B); report it or hand it to a scope`,
        `apps/daemon/src/sessions/site.ts:${firstLine + 1}: a bare void call has no owner for its rejection (rule B); report it or hand it to a scope`,
        `apps/daemon/src/sessions/site.ts:${firstLine + 2}: a bare void call has no owner for its rejection (rule B); report it or hand it to a scope`,
      ])
    })

    test("pre-observed deferreds, existence probes and reported calls are owned by shape", () => {
      const fixture = scoped([
        'import { lstat } from "node:fs/promises"',
        "const settled = Promise.withResolvers<void>()",
        "void settled.promise.catch(() => undefined)",
        "const running = work()",
        "void running.catch(() => {})",
        "void lstat('/tmp/x').catch(() => undefined)",
        "void work().catch(error => report('work', error))",
        "void work().then(() => undefined, error => report('work', error))",
        "void 0",
      ].join("\n"))
      expect(checkErrorModel([fixture], [])).toEqual([])
    })
  })

  describe("rule C: Effect.promise and Effect.async outside runtime/ ratchet through allowances", () => {
    test("refuses a hand-written foreign boundary and resolves aliased imports", () => {
      const fixture = source("apps/daemon/src/machines/site.ts", [
        'import { Effect as E } from "effect"',
        'import * as Fx from "effect/Effect"',
        "export const a = E.promise(() => Promise.resolve(1))",
        "export const b = Fx.async<void>(() => {})",
      ].join("\n"))
      expect(checkErrorModel([fixture], [])).toEqual([
        "apps/daemon/src/machines/site.ts:3: Effect.promise is a hand-written foreign boundary (rule C); use runtime/foreign-work.ts or ratchet an allowance",
        "apps/daemon/src/machines/site.ts:4: Effect.async is a hand-written foreign boundary (rule C); use runtime/foreign-work.ts or ratchet an allowance",
      ])
    })

    test("holding a pre-observed deferred inside a fiber is owned by shape", () => {
      const fixture = source("apps/daemon/src/machines/site.ts", [
        'import { Effect } from "effect"',
        "const finished = Promise.withResolvers<void>()",
        "export const hold = Effect.promise(() => finished.promise).pipe(Effect.uninterruptible)",
      ].join("\n"))
      expect(checkErrorModel([fixture], [])).toEqual([])
    })

    test("the runtime owner directory is outside the rules", () => {
      const fixture = source("apps/daemon/src/runtime/own.ts", [
        'import { Effect } from "effect"',
        "export const a = Effect.promise(() => Promise.resolve(1))",
        "export const b = () => { void a }",
      ].join("\n"))
      expect(checkErrorModel([fixture], [])).toEqual([])
    })
  })

  describe("rule D: bootstrap installs both process handlers", () => {
    const bootstrap = (body: string) => source("apps/daemon/src/bootstrap/daemon-sidecar.ts", body)
    test("refuses a bootstrap missing either handler", () => {
      expect(checkErrorModel([bootstrap('process.once("SIGTERM", () => {})')], [])).toEqual([
        "apps/daemon/src/bootstrap/daemon-sidecar.ts: bootstrap does not install a process.on(\"unhandledRejection\") handler (rule D); a lost rejection must log and exit through the memoized shutdown",
        "apps/daemon/src/bootstrap/daemon-sidecar.ts: bootstrap does not install a process.on(\"uncaughtException\") handler (rule D); a lost rejection must log and exit through the memoized shutdown",
      ])
      expect(checkErrorModel([bootstrap('process.on("unhandledRejection", () => {})')], [])).toEqual([
        "apps/daemon/src/bootstrap/daemon-sidecar.ts: bootstrap does not install a process.on(\"uncaughtException\") handler (rule D); a lost rejection must log and exit through the memoized shutdown",
      ])
    })
    test("accepts both handlers, through on or once", () => {
      expect(checkErrorModel([bootstrap([
        "const fatal = (error: unknown) => { console.error(error) }",
        'process.on("unhandledRejection", fatal)',
        'process.once("uncaughtException", fatal)',
      ].join("\n"))], [])).toEqual([])
    })
    const lifecycle = (body: string) => source("apps/daemon/src/bootstrap/daemon-sidecar-lifecycle.ts", body)
    const installer = [
      "export const installFatalHandlers = (options: { readonly process: Pick<NodeJS.Process, \"on\"> }) => {",
      '  options.process.on("uncaughtException", (error: unknown) => { console.error(error) })',
      '  options.process.on("unhandledRejection", (reason: unknown) => { console.error(reason) })',
      "}",
    ]
    test("follows one call that hands process to an imported installer", () => {
      const entry = bootstrap([
        'import { installFatalHandlers } from "./daemon-sidecar-lifecycle"',
        "const fatal = installFatalHandlers({ process, exit: (code: number) => process.exit(code) })",
      ].join("\n"))
      expect(checkErrorModel([entry, lifecycle(installer.join("\n"))], [])).toEqual([])
    })
    test("refuses a delegate that installs only one handler, or is never handed process", () => {
      const entry = bootstrap([
        'import { installFatalHandlers } from "./daemon-sidecar-lifecycle"',
        "installFatalHandlers({ process })",
      ].join("\n"))
      expect(checkErrorModel([entry, lifecycle([installer[0], installer[1], installer[3]].join("\n"))], [])).toEqual([
        "apps/daemon/src/bootstrap/daemon-sidecar.ts: bootstrap does not install a process.on(\"unhandledRejection\") handler (rule D); a lost rejection must log and exit through the memoized shutdown",
      ])
      const detached = bootstrap([
        'import { installFatalHandlers } from "./daemon-sidecar-lifecycle"',
        "installFatalHandlers({ exit: (code: number) => process.exit(code) })",
      ].join("\n"))
      expect(checkErrorModel([detached, lifecycle(installer.join("\n"))], [])).toEqual([
        "apps/daemon/src/bootstrap/daemon-sidecar.ts: bootstrap does not install a process.on(\"unhandledRejection\") handler (rule D); a lost rejection must log and exit through the memoized shutdown",
        "apps/daemon/src/bootstrap/daemon-sidecar.ts: bootstrap does not install a process.on(\"uncaughtException\") handler (rule D); a lost rejection must log and exit through the memoized shutdown",
      ])
    })
  })

  describe("allowances ratchet by exact count", () => {
    const fixture = scoped([
      "export const a = () => { void work() }",
      "export const b = () => { void work() }",
    ].join("\n"))
    const allowance: ErrorModelAllowance = {
      file: "apps/daemon/src/sessions/site.ts", pattern: "unowned void", count: 2, reason: "pending owner row (fixture)",
    }
    test("an exact count permits the sites", () => {
      expect(checkErrorModel([fixture], [allowance])).toEqual([])
    })
    test("a new site beyond the count is refused with every line", () => {
      const widened = source(fixture.path, `${fixture.text}\nexport const c = () => { void work() }`)
      expect(checkErrorModel([widened], [allowance])).toEqual([
        "apps/daemon/src/sessions/site.ts: 3 unowned void sites exceed the allowance of 2 (lines 7, 8, 9); own the new site or ratchet the count in tooling/check-runtime-ownership.ts",
      ])
    })
    test("a removed site makes the allowance stale so the count only shrinks", () => {
      const narrowed = scoped("export const a = () => { void work() }")
      expect(checkErrorModel([narrowed], [allowance])).toEqual([
        "apps/daemon/src/sessions/site.ts: stale allowance for unowned void: 1 site remains against a count of 2; ratchet it down in tooling/check-runtime-ownership.ts",
      ])
      expect(checkErrorModel([scoped("export const a = 1")], [allowance])).toEqual([
        "apps/daemon/src/sessions/site.ts: stale allowance for unowned void: no site remains; remove it from tooling/check-runtime-ownership.ts",
      ])
    })
    test("an allowance must name a checked file", () => {
      expect(checkErrorModel([], [allowance])).toEqual([
        "apps/daemon/src/sessions/site.ts: allowance names a daemon source that was not checked; remove or correct it",
      ])
    })
  })

  test("every recorded error-model allowance carries a count and a justification", () => {
    for (const allowance of errorModelAllowances) {
      expect(allowance.reason.length).toBeGreaterThan(20)
      expect(allowance.count).toBeGreaterThan(0)
      expect(["silent drain", "unowned void", "Effect.promise", "Effect.async"]).toContain(allowance.pattern)
    }
  })

  test("the daemon tree passes the error model rules", async () => {
    const sources = await collectDaemonSources()
    expect(checkErrorModel(sources)).toEqual([])
  })

  describe("the rebuilt daemon in next/", () => {
    test("is checked from its first file: its sources are collected and pass both gates", async () => {
      const sources = await collectDaemonSources()
      const next = sources.filter((one) => one.path.startsWith("next/apps/daemon/src/"))
      expect(next.map((one) => one.path)).toContain("next/apps/daemon/src/compose.ts")
      expect([checkRuntimeOwnership(next, standaloneRuntimes.filter((one) => one.file.startsWith("next/"))), checkErrorModel(next, [])]).toEqual([[], []])
    })

    test("refuses a runtime made outside its scope module and lets the scope module own one", () => {
      const rogue = source("next/apps/daemon/src/runs/rogue.ts", ['import { Effect } from "effect"', "export const run = () => Effect.runPromise(Effect.void)"].join("\n"))
      const owner = source("next/apps/daemon/src/scope/daemon-runtime.ts", ['import { Effect } from "effect"', "export const run = () => Effect.runSync(Effect.runtime<never>())"].join("\n"))
      expect(checkRuntimeOwnership([rogue, owner], noAllowances)).toEqual([
        "next/apps/daemon/src/runs/rogue.ts:2: Effect.runPromise creates its own Effect runtime; take a scope from the daemon runtime instead",
      ])
    })

    test("holds its entry point to rule D", () => {
      const main = source("next/apps/daemon/src/main.ts", 'process.on("unhandledRejection", () => {})')
      expect(checkErrorModel([main], [])).toEqual([
        'next/apps/daemon/src/main.ts: bootstrap does not install a process.on("uncaughtException") handler (rule D); a lost rejection must log and exit through the memoized shutdown',
      ])
    })
  })
})
