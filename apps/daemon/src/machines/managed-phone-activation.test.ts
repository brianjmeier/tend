import { expect, test } from "bun:test"

import { ManagedPhoneActivationDeferred, runManagedPhoneActivation, runPendingPhoneReproof, runPendingPhoneRetreat,
  type ManagedPhoneActivationPort } from "./managed-phone-activation"
import type { MachineSealBinding } from "./machine-endpoint"

const transient: MachineSealBinding = { version: 1, machineId: "brian@dev.internal",
  installationId: "a".repeat(26), machineRouteId: "b".repeat(26),
  fingerprint: "c".repeat(32), daemonInstanceId: "probe-daemon" }
const normal: MachineSealBinding = { ...transient, daemonInstanceId: "normal-daemon" }

const harness = (failure?: string, recoveryFails = false) => {
  const calls: string[] = []
  const lease = new AbortController()
  let marker = false, pin = false, pending = false, fenced = false, released = false, transientJoined = false
  const step = (name: string) => async (_signal?: AbortSignal) => {
    calls.push(name)
    if (failure === name) throw new Error(`${name} refused`)
  }
  const port: ManagedPhoneActivationPort = {
    proveHomeEnabled: step("home enabled"),
    ensureEnrollment: step("enrolled"),
    stageProjection: step("inert files absent"),
    withGrantLease: async work => {
      calls.push("lease enter")
      try { return await work(lease.signal) } finally { calls.push("lease leave") }
    },
    proveFinalHome: step("final home recheck"),
    fenceManagedClient: async () => { calls.push("fence clients"); fenced = true;
      if (failure === "fence clients") throw new Error("fence clients refused") },
    markPending: async () => { calls.push("pending fsynced"); pending = true;
      if (failure === "pending fsynced") throw new Error("pending fsynced refused") },
    releaseFenceUnlessPending: async () => { calls.push("release fence unless pending"); if (!pending) fenced = false },
    prepareMarkedCandidate: async () => {
      calls.push("stop, stopped, marker fsynced and observed, phone files published")
      expect(fenced && pending).toBe(true)
      marker = true
      if (failure === "prepare marked") throw new Error("prepare marked refused")
    },
    startPersistentInert: step("start inert"),
    provePersistentInert: step("prove inert"),
    probeTransient: async () => {
      calls.push("transient stopped and joined")
      if (failure === "probe transient") throw new Error("probe transient refused")
      transientJoined = true
      return transient
    },
    confirmBinding: async binding => {
      calls.push("pin fsynced")
      expect(binding).toEqual(transient)
      expect(marker && transientJoined).toBe(true)
      if (failure === "pin fsynced") throw new Error("pin fsynced refused")
      pin = true
    },
    stopPersistentInert: step("stop inert"),
    provePersistentStopped: step("stopped before clear"),
    clearExactIntent: async () => {
      calls.push("clear marker")
      expect(pin).toBe(true)
      if (failure === "clear marker") throw new Error("clear marker refused")
      marker = false
    },
    startPersistentNormal: step("start normal"),
    proveNormalRoute: async () => {
      calls.push("prove normal route")
      if (failure === "prove normal route") throw new Error("prove normal route refused")
      return failure === "changed seal" ? { ...normal, fingerprint: "d".repeat(32) } :
        failure === "same daemon" ? { ...transient } : normal
    },
    confirmReady: async () => { calls.push("ready fsynced");
      if (failure === "ready fsynced") throw new Error("ready fsynced refused")
      pending = false },
    releaseManagedClient: async () => {
      calls.push("release client")
      if (failure === "release client") throw new Error("release client refused")
      fenced = false
      released = true
    },
    recoverBeforePin: async () => {
      calls.push("exact inert recovery")
      if (recoveryFails) throw new Error("exact inert recovery refused")
      marker = false
      pending = false
      fenced = false
    },
    keepFencedAfterPin: async () => { calls.push("keep fenced after pin"); fenced = true },
  }
  return { port, calls, state: () => ({ marker, pin, pending, fenced, released, transientJoined }) }
}

test("optional busy admission defers before the pending marker or any phone cutover", async () => {
  const { port, calls, state } = harness()
  await expect(runManagedPhoneActivation({ ...port,
    fenceManagedClient: async () => { throw new ManagedPhoneActivationDeferred() },
  })).rejects.toBeInstanceOf(ManagedPhoneActivationDeferred)
  expect(calls).not.toContain("pending fsynced")
  expect(calls).not.toContain("stop, stopped, marker fsynced and observed, phone files published")
  expect(calls).not.toContain("exact inert recovery")
  expect(state()).toMatchObject({ marker: false, pin: false, pending: false, fenced: false })
})

test("first activation holds the grant lease from final recheck through inert probe, pin, marker clear and normal-route reproof", async () => {
  const { port, calls, state } = harness()
  expect(await runManagedPhoneActivation(port)).toEqual(normal)
  expect(calls).toEqual([
    "home enabled", "enrolled", "inert files absent", "lease enter", "final home recheck", "fence clients", "pending fsynced",
    "stop, stopped, marker fsynced and observed, phone files published", "start inert", "prove inert",
    "transient stopped and joined", "pin fsynced", "stop inert", "stopped before clear", "clear marker",
    "start normal", "prove normal route", "ready fsynced", "release client", "lease leave",
  ])
  expect(state()).toEqual({ marker: false, pin: true, pending: false, fenced: false, released: true, transientJoined: true })
})

test("a disabled or changed home refuses before any marker or machine cutover", async () => {
  for (const boundary of ["home enabled", "final home recheck"]) {
    const { port, calls, state } = harness(boundary)
    await expect(runManagedPhoneActivation(port)).rejects.toThrow(`${boundary} refused`)
    expect(calls).not.toContain("stop, stopped, marker fsynced and observed, phone files published")
    expect(state().pin).toBe(false)
  }
})

test("a lease lost just after the fence and before the pending bit releases the fence it took", async () => {
  const { port, calls, state } = harness("fence clients")
  await expect(runManagedPhoneActivation(port)).rejects.toThrow("fence clients refused")
  expect(calls).not.toContain("pending fsynced")
  expect(calls).toContain("release fence unless pending")
  expect(state()).toMatchObject({ pending: false, marker: false, pin: false, fenced: false })
})

test("an uncertain pending-status write refuses before marker publication and cannot claim a phone route", async () => {
  const { port, calls, state } = harness("pending fsynced")
  await expect(runManagedPhoneActivation(port)).rejects.toThrow("pending fsynced refused")
  expect(calls).not.toContain("stop, stopped, marker fsynced and observed, phone files published")
  expect(state()).toMatchObject({ pending: true, marker: false, pin: false, fenced: true, released: false })
})

for (const boundary of ["prepare marked", "start inert", "prove inert", "probe transient", "pin fsynced"]) {
  test(`a ${boundary} failure runs exact inert recovery before the grant lease leaves`, async () => {
    const { port, calls, state } = harness(boundary)
    await expect(runManagedPhoneActivation(port)).rejects.toThrow(`${boundary} refused`)
    expect(calls.at(-2)).toBe("exact inert recovery")
    expect(calls.at(-1)).toBe("lease leave")
    expect(state()).toMatchObject({ marker: false, pin: false, fenced: false, released: false })
  })
}

test("a failed exact recovery leaves the durable marker and local client fence in place", async () => {
  const { port, calls, state } = harness("probe transient", true)
  await expect(runManagedPhoneActivation(port)).rejects.toBeInstanceOf(AggregateError)
  expect(calls.slice(-2)).toEqual(["exact inert recovery", "lease leave"])
  expect(state()).toMatchObject({ marker: true, pin: false, fenced: true, released: false })
})

for (const boundary of ["stop inert", "stopped before clear", "clear marker", "start normal", "prove normal route", "changed seal", "same daemon", "ready fsynced", "release client"]) {
  test(`a ${boundary} failure after the durable pin reports failure and keeps admission fenced`, async () => {
    const { port, calls, state } = harness(boundary)
    await expect(runManagedPhoneActivation(port)).rejects.toThrow()
    expect(calls.slice(-2)).toEqual(["keep fenced after pin", "lease leave"])
    expect(calls).not.toContain("exact inert recovery")
    expect(state()).toMatchObject({ pin: true, pending: boundary !== "release client", fenced: true, released: false })
  })
}

test("a crash after marker clear and before normal-route reproof cannot be reported as success", async () => {
  const { port, calls, state } = harness("prove normal route")
  await expect(runManagedPhoneActivation(port)).rejects.toThrow("prove normal route refused")
  expect(calls.indexOf("clear marker")).toBeLessThan(calls.indexOf("prove normal route"))
  expect(state()).toEqual({ marker: false, pin: true, pending: true, fenced: true, released: false, transientJoined: true })
})

test("a pending pinned route without a marker takes an exact reproof turn with no publication", async () => {
  const calls: string[] = []
  const signal = new AbortController().signal
  const port = {
    withGrantLease: async <T>(work: (signal: AbortSignal) => Promise<T>) => {
      calls.push("lease enter")
      try { return await work(signal) } finally { calls.push("lease leave") }
    },
    proveFinalHome: async () => { calls.push("final home recheck") },
    fenceManagedClient: async () => { calls.push("fence clients") },
    provePublishedFiles: async () => { calls.push("exact phone files") },
    startPersistentNormal: async () => { calls.push("start normal") },
    proveNormalRoute: async () => { calls.push("sealed normal route"); return normal },
    confirmReady: async () => { calls.push("ready fsynced") },
    releaseManagedClient: async () => { calls.push("release clients") },
    keepFenced: async () => { calls.push("keep fenced") },
  }
  expect(await runPendingPhoneReproof(transient, port)).toEqual(normal)
  expect(calls).toEqual(["lease enter", "fence clients", "final home recheck", "exact phone files",
    "start normal", "sealed normal route", "ready fsynced", "release clients", "lease leave"])
})

for (const failure of ["exact files", "normal proof", "changed pin", "ready write"] as const) {
  test(`pending reproof ${failure} leaves admission fenced and never reports success`, async () => {
    const calls: string[] = []
    const signal = new AbortController().signal
    const step = (name: string) => async () => { calls.push(name); if (name === failure) throw new Error(`${name} refused`) }
    const port = {
      withGrantLease: <T>(work: (signal: AbortSignal) => Promise<T>) => work(signal),
      fenceManagedClient: step("fence"), proveFinalHome: step("home"),
      provePublishedFiles: step("exact files"), startPersistentNormal: step("start"),
      proveNormalRoute: async () => { calls.push("normal proof");
        if (failure === "normal proof") throw new Error("normal proof refused")
        return failure === "changed pin" ? { ...normal, fingerprint: "d".repeat(32) } : normal },
      confirmReady: step("ready write"), releaseManagedClient: step("release"), keepFenced: step("keep fenced"),
    }
    await expect(runPendingPhoneReproof(transient, port)).rejects.toThrow()
    expect(calls.at(-1)).toBe("keep fenced")
    expect(calls).not.toContain("release")
  })
}

test("an inert pending route without a pin retreats only after exact remote proof", async () => {
  const calls: string[] = []
  const step = (name: string) => async () => { calls.push(name) }
  await runPendingPhoneRetreat({
    fenceManagedClient: step("fence"), proveMarkerAbsent: step("marker absent"),
    stopAndProvePersistent: step("persistent stopped"),
    provePhoneFilesAbsent: step("files absent"), provePersistentInert: step("persistent inert"),
    clearPendingWithoutPin: step("pending cleared"), releaseManagedClient: step("release"),
  })
  expect(calls).toEqual(["fence", "marker absent", "persistent stopped", "files absent", "persistent inert", "pending cleared", "release"])
})

for (const failure of ["fence", "marker absent", "persistent stopped", "files absent", "persistent inert", "pending cleared"]) {
  test(`a ${failure} retreat failure leaves pending admission fenced`, async () => {
    const calls: string[] = []
    const step = (name: string) => async () => { calls.push(name); if (name === failure) throw new Error(`${name} refused`) }
    await expect(runPendingPhoneRetreat({
      fenceManagedClient: step("fence"), proveMarkerAbsent: step("marker absent"),
      stopAndProvePersistent: step("persistent stopped"),
      provePhoneFilesAbsent: step("files absent"), provePersistentInert: step("persistent inert"),
      clearPendingWithoutPin: step("pending cleared"), releaseManagedClient: step("release"),
    })).rejects.toThrow(`${failure} refused`)
    expect(calls).not.toContain("release")
  })
}
