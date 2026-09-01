import { expect, test } from "bun:test"

import type { SshCommandResult } from "./machine-ssh"
import {
  withProvisionLockLease,
  type ProvisionLockLease,
  type ProvisionLockTarget,
} from "./provision-lock-lease"

const deferred = <T>() => {
  let resolve!: (value: T | PromiseLike<T>) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}

const identity = (name: "legacy" | "persistent") => ({
  root: `/${name}`,
  lockPath: `/${name}/provision.lock`,
  gatePath: `/${name}/provision.gate`,
  uid: "1000",
  token: name === "legacy" ? "1".repeat(32) : "2".repeat(32),
})

const runnerScript = (fd: 8 | 9): string => `runner-${fd}`
const holderScript = "holder-script"
const success: SshCommandResult = { exitCode: 0, stdout: "", stderr: "" }

const lockTarget = (input: {
  readonly name: "legacy" | "persistent"
  readonly events: string[]
  readonly active: Set<string>
  readonly exited?: ReturnType<typeof deferred<number>>
  readonly acquireFailure?: unknown
  readonly releaseFailure?: unknown
  readonly requiresActive?: string
}): ProvisionLockTarget => ({
  identity: identity(input.name),
  acquire: async () => {
    input.events.push(`acquire ${input.name}`)
    if (input.requiresActive !== undefined) {
      expect(input.active.has(input.requiresActive)).toBe(true)
    }
    if (input.acquireFailure !== undefined) throw input.acquireFailure
    input.active.add(input.name)
    const exited = input.exited ?? deferred<number>()
    return {
      exited: exited.promise,
      release: async () => {
        input.events.push(`release ${input.name}`)
        input.active.delete(input.name)
        if (input.releaseFailure !== undefined) throw input.releaseFailure
      },
    }
  },
})

const nestedRoots = (argv: readonly string[]): readonly string[] => {
  const roots: string[] = []
  let remaining = argv
  while (remaining[3] === "tend-transaction-command") {
    roots.push(remaining[4] ?? "")
    remaining = remaining.slice(10)
  }
  expect(remaining).toEqual(["mutate", "state"])
  return roots
}

test("a dual lease acquires legacy then persistent, admits under both, and releases in reverse", async () => {
  const events: string[] = []
  const active = new Set<string>()
  const legacy = lockTarget({ name: "legacy", events, active })
  const persistent = lockTarget({
    name: "persistent",
    events,
    active,
    requiresActive: "legacy",
  })

  await withProvisionLockLease({
    targets: [legacy, persistent],
    execute: async (argv) => {
      events.push("mutate")
      expect([...active]).toEqual(["legacy", "persistent"])
      expect(nestedRoots(argv)).toEqual(["/legacy", "/persistent"])
      return success
    },
    holderScript,
    runnerScript,
    lostError: () => new Error("lease lost"),
    operation: async (lease) => {
      await lease.runRemote(["mutate", "state"])
    },
  })

  expect(events).toEqual([
    "acquire legacy",
    "acquire persistent",
    "mutate",
    "release persistent",
    "release legacy",
  ])
  expect(active.size).toBe(0)
})

test.each(["legacy", "persistent"] as const)(
  "loss of the %s holder aborts and drains the admitted command before reverse release",
  async (lostName) => {
    const events: string[] = []
    const active = new Set<string>()
    const legacyExit = deferred<number>()
    const persistentExit = deferred<number>()
    const commandStarted = deferred<void>()
    let observedLease: ProvisionLockLease | undefined
    let executeCalls = 0
    const running = withProvisionLockLease({
      targets: [
        lockTarget({ name: "legacy", events, active, exited: legacyExit }),
        lockTarget({
          name: "persistent",
          events,
          active,
          exited: persistentExit,
        }),
      ],
      execute: async (_argv, options) => {
        executeCalls += 1
        events.push("command started")
        commandStarted.resolve()
        await new Promise<void>((resolve) =>
          options?.signal?.addEventListener("abort", () => resolve(), {
            once: true,
          }),
        )
        events.push("command drained")
        return success
      },
      holderScript,
      runnerScript,
      lostError: () => new Error(`${lostName} lease lost`),
      operation: async (lease) => {
        observedLease = lease
        return lease.runRemote(["mutate", "state"])
      },
    })

    await commandStarted.promise
    const lostExit = lostName === "legacy" ? legacyExit : persistentExit
    lostExit.resolve(1)
    await expect(running).rejects.toThrow(`${lostName} lease lost`)
    expect(events.slice(-3)).toEqual([
      "command drained",
      "release persistent",
      "release legacy",
    ])
    await expect(
      observedLease?.runRemote(["late", "mutation"]),
    ).rejects.toThrow(`${lostName} lease lost`)
    expect(executeCalls).toBe(1)
  },
)

test("a holder exit queued immediately before runRemote prevents SSH dispatch", async () => {
  const events: string[] = []
  const active = new Set<string>()
  const exited = deferred<number>()
  let executeCalls = 0

  const running = withProvisionLockLease({
    targets: [lockTarget({ name: "legacy", events, active, exited })],
    execute: async () => {
      executeCalls += 1
      return success
    },
    holderScript,
    runnerScript,
    lostError: () => new Error("lease lost"),
    operation: async (lease) => {
      exited.resolve(1)
      return lease.runRemote(["mutate", "state"])
    },
  })

  await expect(running).rejects.toThrow("lease lost")
  expect(executeCalls).toBe(0)
})

test.each([
  {
    name: "throws",
    factory: () => {
      throw new Error("loss factory failed")
    },
    message: "loss factory failed",
  },
  {
    name: "returns undefined",
    factory: () => undefined,
    message: "Remote provision lock lease was lost.",
  },
] as const)("loss remains recorded when its error factory $name", async (it) => {
  const events: string[] = []
  const active = new Set<string>()
  const exited = deferred<number>()
  const running = withProvisionLockLease({
    targets: [lockTarget({ name: "legacy", events, active, exited })],
    execute: async () => success,
    holderScript,
    runnerScript,
    lostError: it.factory,
    operation: async (lease) => {
      exited.resolve(1)
      await Promise.resolve()
      lease.checkpoint()
    },
  })

  await expect(running).rejects.toThrow(it.message)
  expect(events.at(-1)).toBe("release legacy")
})

test("persistent acquisition failure releases the acquired legacy holder", async () => {
  const events: string[] = []
  const active = new Set<string>()
  const acquisitionFailure = new Error("persistent acquire failed")

  await expect(withProvisionLockLease({
    targets: [
      lockTarget({ name: "legacy", events, active }),
      lockTarget({
        name: "persistent",
        events,
        active,
        acquireFailure: acquisitionFailure,
      }),
    ],
    execute: async () => success,
    holderScript,
    runnerScript,
    lostError: () => new Error("lease lost"),
    operation: async () => undefined,
  })).rejects.toBe(acquisitionFailure)
  expect(events).toEqual([
    "acquire legacy",
    "acquire persistent",
    "release legacy",
  ])
})

test("legacy holder loss aborts persistent acquisition before operation admission", async () => {
  const events: string[] = []
  const active = new Set<string>()
  const legacyExit = deferred<number>()
  const persistentAcquireStarted = deferred<void>()
  let operationEntered = false
  const running = withProvisionLockLease({
    targets: [
      lockTarget({ name: "legacy", events, active, exited: legacyExit }),
      {
        identity: identity("persistent"),
        acquire: async (signal) => {
          events.push("acquire persistent")
          expect(active.has("legacy")).toBe(true)
          persistentAcquireStarted.resolve()
          await new Promise<void>((resolve) =>
            signal.addEventListener("abort", () => resolve(), { once: true }),
          )
          events.push("persistent acquisition aborted")
          throw new Error("persistent acquisition cancelled")
        },
      },
    ],
    execute: async () => success,
    holderScript,
    runnerScript,
    lostError: () => new Error("legacy lease lost"),
    operation: async () => {
      operationEntered = true
    },
  })

  await persistentAcquireStarted.promise
  legacyExit.resolve(1)
  await expect(running).rejects.toThrow("legacy lease lost")
  expect(operationEntered).toBe(false)
  expect(events).toEqual([
    "acquire legacy",
    "acquire persistent",
    "persistent acquisition aborted",
    "release legacy",
  ])
})

test("operation and both release failures retain primary, persistent, legacy order", async () => {
  const events: string[] = []
  const active = new Set<string>()
  const primary = new Error("operation failed")
  const persistentRelease = new Error("persistent release failed")
  const legacyRelease = new Error("legacy release failed")

  const failure = await withProvisionLockLease({
    targets: [
      lockTarget({
        name: "legacy",
        events,
        active,
        releaseFailure: legacyRelease,
      }),
      lockTarget({
        name: "persistent",
        events,
        active,
        releaseFailure: persistentRelease,
      }),
    ],
    execute: async () => success,
    holderScript,
    runnerScript,
    lostError: () => new Error("lease lost"),
    operation: async () => {
      throw primary
    },
  }).catch((error) => error) as AggregateError

  expect(failure).toBeInstanceOf(AggregateError)
  expect(failure.errors).toEqual([
    primary,
    persistentRelease,
    legacyRelease,
  ])
  expect(events.slice(-2)).toEqual([
    "release persistent",
    "release legacy",
  ])
})

test("a release failure replaces a sole stopped cancellation", async () => {
  const events: string[] = []
  const active = new Set<string>()
  const stopped = new Error("stopped")
  const releaseFailure = new Error("release failed")

  await expect(withProvisionLockLease({
    targets: [lockTarget({
      name: "legacy",
      events,
      active,
      releaseFailure,
    })],
    execute: async () => success,
    holderScript,
    runnerScript,
    lostError: () => new Error("lease lost"),
    isCancellation: (error) => error === stopped,
    operation: async () => {
      throw stopped
    },
  })).rejects.toBe(releaseFailure)
})
