import { expect, test } from "bun:test"

import { runManagedPhoneActivation } from "./managed-phone-activation"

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
      proveHomeEnabled: step("prove enabled home"),
      ensureEnrollment: step("enroll route"),
      stageProjection: step("stage public grants"),
      fenceManagedClient: step("fence managed client"),
      stopPersistent: step("stop persistent"),
      publishProjection: step("publish public grants"),
      publishRelay: step("publish relay"),
      publishCredential: step("publish machine credential"),
      startPersistent: step("start persistent"),
      provePhoneRoute: step("prove sealed phone route"),
      confirmBinding: step("save verified pin"),
      releaseManagedClient: step("release managed client"),
      restorePriorState: step("restore prior state and service"),
    },
  }
}

test("later home enable adds an empty-grant phone route only after local persistence and enrollment", async () => {
  const { calls, port } = harness()
  await runManagedPhoneActivation(port)
  expect(calls).toEqual([
    "prove enabled home", "enroll route", "stage public grants", "fence managed client",
    "stop persistent", "publish public grants", "publish relay", "publish machine credential",
    "start persistent", "prove sealed phone route", "save verified pin", "release managed client",
  ])
})

test("an off home refuses before enrollment or credential publication", async () => {
  const { calls, fail, port } = harness()
  fail.add("prove enabled home")
  await expect(runManagedPhoneActivation(port)).rejects.toThrow("prove enabled home refused")
  expect(calls).toEqual(["prove enabled home"])
})

test("a failed route proof restores the previous service and never saves an unverified pin", async () => {
  const { calls, fail, port } = harness()
  fail.add("prove sealed phone route")
  await expect(runManagedPhoneActivation(port)).rejects.toThrow("prove sealed phone route refused")
  expect(calls.slice(-2)).toEqual(["prove sealed phone route", "restore prior state and service"])
  expect(calls).not.toContain("save verified pin")
})

test("an ambiguous stop and a failed restore keep both causes", async () => {
  const { calls, fail, port } = harness()
  fail.add("stop persistent")
  fail.add("restore prior state and service")
  await expect(runManagedPhoneActivation(port)).rejects.toBeInstanceOf(AggregateError)
  expect(calls.slice(-2)).toEqual(["stop persistent", "restore prior state and service"])
})

test("an ambiguous client fence restores prior admission before reporting failure", async () => {
  const { calls, fail, port } = harness()
  fail.add("fence managed client")
  await expect(runManagedPhoneActivation(port)).rejects.toThrow("fence managed client refused")
  expect(calls.slice(-2)).toEqual(["fence managed client", "restore prior state and service"])
  expect(calls).not.toContain("stop persistent")
})

for (const boundary of [
  "stop persistent", "publish public grants", "publish relay",
  "publish machine credential", "start persistent", "prove sealed phone route",
  "save verified pin", "release managed client",
]) {
  test(`a failure at ${boundary} restores the prior local service before reporting failure`, async () => {
    const { calls, fail, port } = harness()
    fail.add(boundary)
    await expect(runManagedPhoneActivation(port)).rejects.toThrow(`${boundary} refused`)
    expect(calls.at(-1)).toBe("restore prior state and service")
    expect(calls.indexOf("restore prior state and service")).toBeGreaterThan(calls.indexOf(boundary))
    if (boundary !== "save verified pin" && boundary !== "release managed client") expect(calls).not.toContain("save verified pin")
  })
}
