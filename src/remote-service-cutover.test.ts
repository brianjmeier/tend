import { expect, test } from "bun:test"

import {
  RemoteServiceCutoverConflict,
  runRemoteServiceCutover,
  type RemoteServiceCutoverOperations,
  type RemoteServiceCutoverLease,
  type RemoteStateAuthority,
} from "./remote-service-cutover"

const world = (initial: RemoteStateAuthority = "legacy") => {
  const events: string[] = []
  let authority = initial
  let failAt: string | undefined
  let publishBeforeMigrationFailure = false
  let held = false
  let loseAfter: string | undefined
  const lost = new AbortController()
  const step = async (name: string): Promise<void> => {
    events.push(name)
    if (failAt === name) throw new Error(`${name} failed`)
    if (loseAfter === name) {
      held = false
      lost.abort()
    }
  }
  const lease: RemoteServiceCutoverLease = {
    signal: lost.signal,
    checkpoint: () => {
      if (!held) throw new Error("cutover lease lost")
    },
  }
  const operations: RemoteServiceCutoverOperations = {
    provePrerequisites: () => step("prove prerequisites"),
    withCutoverLease: async (operation) => {
      events.push("acquire legacy lease", "acquire persistent lease")
      held = true
      try {
        return await operation(lease)
      } finally {
        events.push("release persistent lease", "release legacy lease")
        held = false
      }
    },
    observeAuthority: async () => {
      await step("observe authority")
      return authority
    },
    convergeLegacyBridge: () => step("converge legacy bridge"),
    preparePersistentCandidate: () => step("prepare persistent candidate"),
    sealLegacyProvisioning: () => step("seal legacy provisioning"),
    stopLegacyBridge: () => step("stop legacy bridge"),
    migrateState: async () => {
      events.push("migrate state")
      if (publishBeforeMigrationFailure) authority = "persistent"
      if (failAt === "migrate state") throw new Error("migrate state failed")
      authority = "persistent"
    },
    startPersistentService: () => step("start persistent service"),
    provePersistentService: () => step("prove persistent service"),
    stopPersistentService: () => step("stop persistent service"),
    ensureFallbackBridge: async (_lease, fallbackAuthority) => {
      await step(`ensure ${fallbackAuthority} fallback bridge`)
    },
    proveFallbackBridge: async (_lease, fallbackAuthority) => {
      await step(`prove ${fallbackAuthority} fallback bridge`)
    },
    cleanupPreviousGeneration: () => step("cleanup previous generation"),
  }
  return {
    events,
    operations,
    authority: (next?: RemoteStateAuthority) => {
      if (next !== undefined) authority = next
      return authority
    },
    fail: (name: string, afterPublication = false) => {
      failAt = name
      publishBeforeMigrationFailure = afterPublication
    },
    loseLeaseAfter: (name: string) => {
      loseAfter = name
    },
  }
}

test("legacy cutover proves availability before crossing each one-way boundary", async () => {
  const it = world()

  await expect(runRemoteServiceCutover(it.operations)).resolves.toEqual({
    authority: "persistent",
  })
  expect(it.events).toEqual([
    "prove prerequisites",
    "acquire legacy lease",
    "acquire persistent lease",
    "observe authority",
    "converge legacy bridge",
    "prepare persistent candidate",
    "seal legacy provisioning",
    "stop legacy bridge",
    "migrate state",
    "start persistent service",
    "prove persistent service",
    "cleanup previous generation",
    "release persistent lease",
    "release legacy lease",
  ])
})

test.each([
  "prove prerequisites",
  "converge legacy bridge",
  "prepare persistent candidate",
] as const)("a %s failure leaves the live bridge untouched", async (failure) => {
  const it = world()
  it.fail(failure)

  await expect(runRemoteServiceCutover(it.operations)).rejects.toThrow(
    `${failure} failed`,
  )
  expect(it.events).not.toContain("seal legacy provisioning")
  expect(it.events).not.toContain("stop legacy bridge")
  expect(it.events).not.toContain("migrate state")
  expect(it.events).not.toContain("start persistent service")
  if (failure === "prove prerequisites") {
    expect(it.events).not.toContain("acquire legacy lease")
  } else {
    expect(it.events.slice(-2)).toEqual([
      "release persistent lease",
      "release legacy lease",
    ])
  }
})

test("an ambiguous seal result never stops the still-healthy bridge", async () => {
  const it = world()
  it.fail("seal legacy provisioning")

  await expect(runRemoteServiceCutover(it.operations)).rejects.toThrow(
    "seal legacy provisioning failed",
  )
  expect(it.events).not.toContain("stop legacy bridge")
  expect(it.events).not.toContain("migrate state")
  expect(it.events.slice(-2)).toEqual([
    "release persistent lease",
    "release legacy lease",
  ])
})

test("an ambiguous bridge stop re-observes legacy authority before restoring it", async () => {
  const it = world()
  it.fail("stop legacy bridge")

  await expect(runRemoteServiceCutover(it.operations)).rejects.toThrow(
    "stop legacy bridge failed",
  )
  expect(it.events).toContain("ensure legacy fallback bridge")
  expect(it.events).toContain("prove legacy fallback bridge")
  expect(it.events).not.toContain("migrate state")
})

test("a pre-publication migration failure restores the sealed legacy bridge", async () => {
  const it = world()
  it.fail("migrate state")

  await expect(runRemoteServiceCutover(it.operations)).rejects.toThrow(
    "migrate state failed",
  )
  expect(it.events.slice(-3)).toEqual([
    "prove legacy fallback bridge",
    "release persistent lease",
    "release legacy lease",
  ])
  expect(it.events).toContain("ensure legacy fallback bridge")
})

test("a lost migration answer after publication never rolls state backward", async () => {
  const it = world()
  it.fail("migrate state", true)

  await expect(runRemoteServiceCutover(it.operations)).rejects.toThrow(
    "migrate state failed",
  )
  expect(it.events.slice(-4)).toEqual([
    "ensure persistent fallback bridge",
    "prove persistent fallback bridge",
    "release persistent lease",
    "release legacy lease",
  ])
  expect(it.events).not.toContain("ensure legacy fallback bridge")
})

test("a failed persistent candidate restores a bridge on persistent state", async () => {
  const it = world()
  it.fail("prove persistent service")

  await expect(runRemoteServiceCutover(it.operations)).rejects.toThrow(
    "prove persistent service failed",
  )
  expect(it.events.slice(-4)).toEqual([
    "ensure persistent fallback bridge",
    "prove persistent fallback bridge",
    "release persistent lease",
    "release legacy lease",
  ])
})

test("conflicting authority never guesses a rollback mutation", async () => {
  const it = world()
  it.fail("stop legacy bridge")
  const originalObserve = it.operations.observeAuthority
  let observations = 0
  it.operations.observeAuthority = async (lease) => {
    observations += 1
    if (observations === 1) return originalObserve(lease)
    it.events.push("observe authority")
    return "conflict"
  }

  const failure = runRemoteServiceCutover(it.operations).catch((error) => error)
  await expect(failure).resolves.toBeInstanceOf(AggregateError)
  const aggregate = await failure as AggregateError
  expect(aggregate.errors[0]).toEqual(new Error("stop legacy bridge failed"))
  expect(aggregate.errors[1]).toBeInstanceOf(RemoteServiceCutoverConflict)
  expect(it.events.some((event) => event.includes("fallback"))).toBe(false)
})

test("persistent retry adopts authority without remigrating", async () => {
  const it = world("persistent")

  await expect(runRemoteServiceCutover(it.operations)).resolves.toEqual({
    authority: "persistent",
  })
  expect(it.events).toEqual([
    "prove prerequisites",
    "acquire legacy lease",
    "acquire persistent lease",
    "observe authority",
    "prepare persistent candidate",
    "seal legacy provisioning",
    "stop legacy bridge",
    "start persistent service",
    "prove persistent service",
    "cleanup previous generation",
    "release persistent lease",
    "release legacy lease",
  ])
})

test("cleanup failure preserves the healthy persistent owner", async () => {
  const it = world()
  it.fail("cleanup previous generation")

  const result = await runRemoteServiceCutover(it.operations)
  expect(result.authority).toBe("persistent")
  expect(result.maintenanceFailure).toEqual(
    new Error("cleanup previous generation failed"),
  )
  expect(it.events).not.toContain("stop persistent service")
  expect(it.events.some((event) => event.includes("fallback"))).toBe(false)
})

test("an ambiguous persistent-service stop never starts a second owner", async () => {
  const it = world()
  it.fail("prove persistent service")
  const stopFailure = new Error("stop persistent service failed")
  it.operations.stopPersistentService = async () => {
    it.events.push("stop persistent service")
    throw stopFailure
  }

  const failure = await runRemoteServiceCutover(it.operations).catch(
    (error) => error,
  ) as AggregateError
  expect(failure).toBeInstanceOf(AggregateError)
  expect(failure.errors).toEqual([
    new Error("prove persistent service failed"),
    stopFailure,
  ])
  expect(it.events.some((event) => event.includes("fallback"))).toBe(false)
  expect(it.events.slice(-2)).toEqual([
    "release persistent lease",
    "release legacy lease",
  ])
})

test.each(["ensure", "prove"] as const)(
  "a fallback %s failure retains the primary cutover failure first",
  async (failedFallback) => {
    const it = world()
    it.fail("migrate state")
    const rollbackFailure = new Error(`${failedFallback} fallback failed`)
    if (failedFallback === "ensure") {
      it.operations.ensureFallbackBridge = async () => {
        it.events.push("ensure legacy fallback bridge")
        throw rollbackFailure
      }
    } else {
      it.operations.proveFallbackBridge = async () => {
        it.events.push("prove legacy fallback bridge")
        throw rollbackFailure
      }
    }

    const failure = await runRemoteServiceCutover(it.operations).catch(
      (error) => error,
    ) as AggregateError
    expect(failure).toBeInstanceOf(AggregateError)
    expect(failure.errors).toEqual([
      new Error("migrate state failed"),
      rollbackFailure,
    ])
    expect(it.events.slice(-2)).toEqual([
      "release persistent lease",
      "release legacy lease",
    ])
  },
)

test("loss of either nested holder prevents every later mutation and still releases in reverse order", async () => {
  const it = world()
  it.loseLeaseAfter("seal legacy provisioning")

  const failure = await runRemoteServiceCutover(it.operations).catch(
    (error) => error,
  ) as Error
  expect(failure).toEqual(new Error("cutover lease lost"))
  expect(it.events).not.toContain("stop legacy bridge")
  expect(it.events).not.toContain("migrate state")
  expect(it.events.slice(-2)).toEqual([
    "release persistent lease",
    "release legacy lease",
  ])
})
