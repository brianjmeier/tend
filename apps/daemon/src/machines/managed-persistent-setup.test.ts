import { expect, test } from "bun:test"

import { runManagedPersistentSetup } from "./managed-persistent-setup"

const harness = () => {
  const calls: string[] = []
  const fail = new Set<string>()
  const step = (name: string) => async () => {
    calls.push(name)
    if (fail.has(name)) throw new Error(`${name} refused`)
  }
  return {
    calls, fail,
    port: {
      convergeTransient: step("converge transient"),
      provePersistentPrerequisites: step("prove linger and manager"),
      prepareCandidate: step("prepare inert service"),
      fenceUnpublishedClient: step("fence unpublished client"),
      unfenceUnpublishedClient: step("unfence unpublished client"),
      releaseTransientConvergence: step("release transient convergence"),
      cutover: async (work: () => Promise<void>) => {
        await step("seal legacy gate")()
        try { await work() } finally { calls.push("release sealed fence") }
      },
      stopTransient: step("stop exact transient"),
      migrate: step("migrate private state"),
      startPersistent: step("start persistent"),
      provePersistent: step("prove persistent"),
      restoreTransient: step("restore exact transient"),
    },
  }
}

test("normal setup makes the local service persistent before exposing a client, with no phone door step", async () => {
  const { calls, port } = harness()
  await runManagedPersistentSetup(port)
  expect(calls).toEqual([
    "converge transient", "prove linger and manager", "prepare inert service",
    "fence unpublished client", "release transient convergence", "seal legacy gate", "stop exact transient",
    "migrate private state", "start persistent", "release sealed fence", "prove persistent",
  ])
})

test("a missing host prerequisite leaves the transient service standing and releases its convergence", async () => {
  const { calls, fail, port } = harness()
  fail.add("prove linger and manager")
  await expect(runManagedPersistentSetup(port)).rejects.toThrow("prove linger and manager refused")
  expect(calls).toEqual(["converge transient", "prove linger and manager", "release transient convergence"])
})

test("a post-stop failure restores the exact transient service before reporting failure", async () => {
  const { calls, fail, port } = harness()
  fail.add("start persistent")
  await expect(runManagedPersistentSetup(port)).rejects.toThrow("start persistent refused")
  expect(calls.slice(-4)).toEqual(["migrate private state", "start persistent", "release sealed fence", "restore exact transient"])
})

test("a failed restore is reported alongside the failed persistent activation", async () => {
  const { fail, port } = harness()
  fail.add("prove persistent")
  fail.add("restore exact transient")
  await expect(runManagedPersistentSetup(port)).rejects.toBeInstanceOf(AggregateError)
})

test("an ambiguous stop answer also restores the transient service", async () => {
  const { calls, fail, port } = harness()
  fail.add("stop exact transient")
  await expect(runManagedPersistentSetup(port)).rejects.toThrow("stop exact transient refused")
  expect(calls.slice(-3)).toEqual(["stop exact transient", "release sealed fence", "restore exact transient"])
})

test("a refused seal stops nothing and restores the transient service it left standing", async () => {
  const { calls, fail, port } = harness()
  fail.add("seal legacy gate")
  await expect(runManagedPersistentSetup(port)).rejects.toThrow("seal legacy gate refused")
  expect(calls.slice(-2)).toEqual(["seal legacy gate", "restore exact transient"])
  expect(calls).not.toContain("stop exact transient")
})

test("a failed transient convergence never releases an admission it did not acquire", async () => {
  const { calls, fail, port } = harness()
  fail.add("converge transient")
  await expect(runManagedPersistentSetup(port)).rejects.toThrow("converge transient refused")
  expect(calls).toEqual(["converge transient"])
})

test("a release failure retries cleanup and un-fences the still-running transient client", async () => {
  const { calls, port } = harness()
  let attempts = 0
  await expect(runManagedPersistentSetup({
    ...port,
    releaseTransientConvergence: async () => {
      calls.push("release transient convergence")
      if (++attempts === 1) throw new Error("release refused")
    },
  })).rejects.toThrow("release refused")
  expect(calls).toEqual([
    "converge transient", "prove linger and manager", "prepare inert service",
    "fence unpublished client", "release transient convergence",
    "release transient convergence", "unfence unpublished client",
  ])
})

test("an ambiguous pre-stop fence is un-fenced and the convergence released", async () => {
  const { calls, fail, port } = harness()
  fail.add("fence unpublished client")
  await expect(runManagedPersistentSetup(port)).rejects.toThrow("fence unpublished client refused")
  expect(calls.slice(-3)).toEqual([
    "fence unpublished client", "release transient convergence", "unfence unpublished client",
  ])
})
