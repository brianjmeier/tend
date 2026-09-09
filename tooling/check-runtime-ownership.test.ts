import { describe, expect, test } from "bun:test"

import {
  checkRuntimeOwnership,
  collectDaemonSources,
  pendingOwners,
  standaloneRuntimes,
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
    const scoped = source("apps/daemon/src/contexts/fine.ts", [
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
      "apps/daemon/src/machines/remote-maintenance-bootstrap-ssh.ts",
      "apps/daemon/src/machines/remote-user-service-upgrade.ts",
    ])
  })

  test("the daemon tree passes the gate", async () => {
    const sources = await collectDaemonSources()
    expect(sources.length).toBeGreaterThan(50)
    expect(sources.some((entry) => entry.path.includes(".test."))).toBe(false)
    expect(checkRuntimeOwnership(sources)).toEqual([])
  })
})
