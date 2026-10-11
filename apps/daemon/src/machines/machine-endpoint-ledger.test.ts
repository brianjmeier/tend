import { expect, test } from "bun:test"
import { chmod, link, lstat, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

import {
  createMachineEndpointLedgerOwner,
  machineEndpointLedgerPath,
  openMachineEndpointLedger,
  recordedRouteOf,
  type MachineEndpointIntent,
} from "./machine-endpoint-ledger"
import { machinePhoneCatalog } from "./machine-phone-catalog"
import { writeOwnerFile } from "../state/owner-file"

const INSTALLATION_ID = "abcdefghijklmnopqrstuvwxyz"
const MACHINE_A = "brian@dev-a.internal"
const MACHINE_B = "brian@dev-b.internal"
const ROUTE_A = "bcdefghijklmnopqrstuvwxyza"
const ROUTE_B = "cdefghijklmnopqrstuvwxyzab"

const temporaryState = async (): Promise<string> =>
  mkdtemp(join(tmpdir(), "tend-machine-endpoints-"))

const writeLedgerFixture = async (
  stateDirectory: string,
  contents: string,
  mode = 0o600,
): Promise<string> => {
  const path = machineEndpointLedgerPath(stateDirectory)
  await mkdir(dirname(path), { recursive: true, mode: 0o700 })
  await writeFile(path, contents, { mode })
  return path
}

const awaiting = (machineId: string): MachineEndpointIntent => ({
  machineId,
  installationId: INSTALLATION_ID,
  route: { kind: "awaiting" },
})

const recorded = (machineId: string, machineRouteId: string): MachineEndpointIntent => ({
  machineId,
  installationId: INSTALLATION_ID,
  route: { kind: "recorded", machineRouteId },
})

const routeOf = (intent: MachineEndpointIntent) => {
  if (intent.route.kind !== "recorded") throw new Error("The ledger entry is not recorded.")
  return intent.route
}

test("opening the endpoint ledger alone creates no machine authority", async () => {
  const stateDirectory = await temporaryState()
  try {
    const ledger = await openMachineEndpointLedger({
      stateDirectory,
      installationId: INSTALLATION_ID,
    })
    expect(ledger.entries()).toEqual([])
    expect(await Bun.file(machineEndpointLedgerPath(stateDirectory)).exists()).toBe(false)
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("opening refuses before writes when parent-directory durability is unacknowledged", async () => {
  const stateDirectory = await temporaryState()
  let writes = 0
  try {
    await expect(openMachineEndpointLedger({
      stateDirectory,
      installationId: INSTALLATION_ID,
      syncDirectory: async () => {
        throw new Error("parent sync refused")
      },
      writeDocument: async () => {
        writes += 1
      },
    })).rejects.toThrow("machine endpoint ledger")
    expect(writes).toBe(0)
    expect(await Bun.file(machineEndpointLedgerPath(stateDirectory)).exists()).toBe(false)

    const reopened = await openMachineEndpointLedger({
      stateDirectory,
      installationId: INSTALLATION_ID,
    })
    await expect(reopened.ensure(MACHINE_A)).resolves.toEqual(awaiting(MACHINE_A))
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("concurrent ensures create one durable awaiting row per canonical machine and reuse it after restart", async () => {
  const stateDirectory = await temporaryState()
  try {
    const ledger = await openMachineEndpointLedger({
      stateDirectory,
      installationId: INSTALLATION_ID,
    })
    const [left, right] = await Promise.all([
      ledger.ensure(MACHINE_A),
      ledger.ensure(MACHINE_A),
    ])
    expect(left).toEqual(awaiting(MACHINE_A))
    expect(right).toEqual(left)
    expect(await ledger.ensure(MACHINE_B)).toEqual(awaiting(MACHINE_B))

    const path = machineEndpointLedgerPath(stateDirectory)
    const metadata = await lstat(path)
    expect(metadata.mode & 0o777).toBe(0o600)
    expect(metadata.nlink).toBe(1)
    const document = JSON.parse(await readFile(path, "utf8"))
    expect(document.version).toBe(2)
    expect(document.machines).toEqual([awaiting(MACHINE_A), awaiting(MACHINE_B)])

    const restarted = await openMachineEndpointLedger({
      stateDirectory,
      installationId: INSTALLATION_ID,
    })
    expect(await restarted.ensure(MACHINE_A)).toEqual(left)
    expect(restarted.entries()).toEqual([left, awaiting(MACHINE_B)])
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("persisted machine order is code-unit stable across locales", async () => {
  const stateDirectory = await temporaryState()
  const upper = "A@dev.internal"
  const lower = "a@dev.internal"
  try {
    const ledger = await openMachineEndpointLedger({
      stateDirectory,
      installationId: INSTALLATION_ID,
    })
    await ledger.ensure(lower)
    await ledger.ensure(upper)

    expect(ledger.entries().map(({ machineId }) => machineId)).toEqual([
      upper,
      lower,
    ])
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("an awaiting machine records its route once and the receipt survives restart", async () => {
  const stateDirectory = await temporaryState()
  try {
    const ledger = await openMachineEndpointLedger({
      stateDirectory,
      installationId: INSTALLATION_ID,
    })
    expect(await ledger.ensure(MACHINE_A)).toEqual(awaiting(MACHINE_A))
    await expect(ledger.recordRoute(MACHINE_B, ROUTE_B)).rejects.toThrow("machine endpoint ledger")
    await expect(ledger.recordRoute(MACHINE_A, "short")).rejects.toThrow("machine endpoint ledger")
    const receipt = await ledger.recordRoute(MACHINE_A, ROUTE_A)
    expect(receipt).toEqual(recorded(MACHINE_A, ROUTE_A))
    expect(await ledger.recordRoute(MACHINE_A, ROUTE_A)).toEqual(receipt)

    const restarted = await openMachineEndpointLedger({
      stateDirectory,
      installationId: INSTALLATION_ID,
    })
    expect(restarted.entries()).toEqual([receipt])
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("a different route replaces the recorded route and its pin but keeps a pending activation", async () => {
  const stateDirectory = await temporaryState()
  try {
    const ledger = await openMachineEndpointLedger({
      stateDirectory,
      installationId: INSTALLATION_ID,
    })
    await ledger.ensure(MACHINE_A)
    await ledger.recordRoute(MACHINE_A, ROUTE_A)
    await ledger.confirmBinding({ version: 1, machineId: MACHINE_A, installationId: INSTALLATION_ID,
      machineRouteId: ROUTE_A, fingerprint: "a".repeat(32), daemonInstanceId: "d-1" })
    await ledger.markPhoneActivationPending(MACHINE_A)
    expect(routeOf(ledger.entries()[0]!)).toMatchObject({ fingerprint: "a".repeat(32), phoneActivationPending: true })

    const replaced = await ledger.recordRoute(MACHINE_A, ROUTE_B)
    expect(replaced.route).toEqual({ kind: "recorded", machineRouteId: ROUTE_B, phoneActivationPending: true })
    expect(replaced.route).not.toHaveProperty("fingerprint")

    const restarted = await openMachineEndpointLedger({
      stateDirectory,
      installationId: INSTALLATION_ID,
    })
    expect(restarted.entries()).toEqual([replaced])
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("a different route for a machine with no pending activation records no pending flag", async () => {
  const stateDirectory = await temporaryState()
  try {
    const ledger = await openMachineEndpointLedger({
      stateDirectory,
      installationId: INSTALLATION_ID,
    })
    await ledger.ensure(MACHINE_A)
    await ledger.recordRoute(MACHINE_A, ROUTE_A)
    await ledger.confirmBinding({ version: 1, machineId: MACHINE_A, installationId: INSTALLATION_ID,
      machineRouteId: ROUTE_A, fingerprint: "a".repeat(32), daemonInstanceId: "d-1" })

    const replaced = await ledger.recordRoute(MACHINE_A, ROUTE_B)
    expect(replaced).toEqual(recorded(MACHINE_A, ROUTE_B))
    expect(replaced.route).not.toHaveProperty("fingerprint")
    expect(replaced.route).not.toHaveProperty("phoneActivationPending")

    const restarted = await openMachineEndpointLedger({
      stateDirectory,
      installationId: INSTALLATION_ID,
    })
    expect(restarted.entries()).toEqual([replaced])
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("a ledger-v1 document beside ledger-v2 is ignored and left in place", async () => {
  const stateDirectory = await temporaryState()
  try {
    const path = await writeLedgerFixture(
      stateDirectory,
      `${JSON.stringify({ version: 2, installationId: INSTALLATION_ID, machines: [recorded(MACHINE_A, ROUTE_A)] })}\n`,
    )
    const legacy = join(dirname(path), "ledger-v1.json")
    const legacyContents = `${JSON.stringify({
      version: 1,
      installationId: INSTALLATION_ID,
      machines: [{ machineId: MACHINE_B, installationId: INSTALLATION_ID, machineRouteId: ROUTE_B, generation: 0, secret: "22".repeat(32), enrolled: true }],
    })}\n`
    await writeFile(legacy, legacyContents, { mode: 0o600 })

    const ledger = await openMachineEndpointLedger({
      stateDirectory,
      installationId: INSTALLATION_ID,
    })
    expect(ledger.entries()).toEqual([recorded(MACHINE_A, ROUTE_A)])
    expect(await readFile(legacy, "utf8")).toBe(legacyContents)
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("a verified machine seal pin survives restart and refuses another route", async () => {
  const stateDirectory = await temporaryState()
  try {
    const ledger = await openMachineEndpointLedger({ stateDirectory, installationId: INSTALLATION_ID })
    await ledger.ensure(MACHINE_A)
    const binding = { version: 1 as const, machineId: MACHINE_A, installationId: INSTALLATION_ID, machineRouteId: ROUTE_A, fingerprint: "a".repeat(32), daemonInstanceId: "d-1" }
    await expect(ledger.confirmBinding(binding)).rejects.toThrow("machine endpoint ledger")
    await ledger.recordRoute(MACHINE_A, ROUTE_A)
    await expect(ledger.confirmBinding({ ...binding, machineRouteId: ROUTE_B })).rejects.toThrow("machine endpoint ledger")
    const pinned = await ledger.confirmBinding(binding)
    expect(routeOf(pinned)).toMatchObject({ machineRouteId: ROUTE_A, fingerprint: binding.fingerprint })
    expect(await ledger.confirmBinding(binding)).toEqual(pinned)
    const reopened = await openMachineEndpointLedger({ stateDirectory, installationId: INSTALLATION_ID })
    expect(reopened.entries()).toEqual([pinned])
  } finally { await rm(stateDirectory, { recursive: true, force: true }) }
})

test("a pending phone activation hides a saved pin across restart until the exact normal binding is confirmed", async () => {
  const stateDirectory = await temporaryState()
  try {
    const ledger = await openMachineEndpointLedger({ stateDirectory, installationId: INSTALLATION_ID })
    await ledger.ensure(MACHINE_A)
    const awaiting = await ledger.markPhoneActivationPending(MACHINE_A)
    expect(awaiting.route).toMatchObject({ kind: "awaiting", phoneActivationPending: true })
    await ledger.recordRoute(MACHINE_A, ROUTE_A)
    const old = { version: 1 as const, machineId: MACHINE_A, installationId: INSTALLATION_ID,
      machineRouteId: ROUTE_A, fingerprint: "a".repeat(32), daemonInstanceId: "d-1" }
    await ledger.confirmBinding(old)
    const pending = await ledger.markPhoneActivationPending(MACHINE_A)
    expect(routeOf(pending)).toMatchObject({ fingerprint: old.fingerprint, phoneActivationPending: true })
    const restarted = await openMachineEndpointLedger({ stateDirectory, installationId: INSTALLATION_ID })
    expect(routeOf(restarted.entries()[0]!).phoneActivationPending).toBe(true)
    const next = { ...old, fingerprint: "b".repeat(32), daemonInstanceId: "d-2" }
    await restarted.confirmBinding(next)
    await expect(restarted.clearPhoneActivationPendingWithoutPin(MACHINE_A)).rejects.toThrow("machine endpoint ledger")
    expect(routeOf(restarted.entries()[0]!)).toMatchObject({ phoneActivationPending: true, fingerprint: next.fingerprint })
    await expect(restarted.confirmPhoneActivationReady(old)).rejects.toThrow("machine endpoint ledger")
    await expect(restarted.confirmPhoneActivationReady({ ...next, machineRouteId: ROUTE_B })).rejects.toThrow("machine endpoint ledger")
    expect(routeOf(await restarted.confirmPhoneActivationReady(next))).not.toHaveProperty("phoneActivationPending")
    const final = await openMachineEndpointLedger({ stateDirectory, installationId: INSTALLATION_ID })
    expect(routeOf(final.entries()[0]!)).toMatchObject({ fingerprint: next.fingerprint })
    expect(routeOf(final.entries()[0]!)).not.toHaveProperty("phoneActivationPending")
  } finally { await rm(stateDirectory, { recursive: true, force: true }) }
})

test("first phone activation durably fences a recorded route before it has a pin", async () => {
  const stateDirectory = await temporaryState()
  try {
    const ledger = await openMachineEndpointLedger({ stateDirectory, installationId: INSTALLATION_ID })
    await ledger.ensure(MACHINE_A)
    await ledger.recordRoute(MACHINE_A, ROUTE_A)
    const pending = await ledger.markPhoneActivationPending(MACHINE_A)
    expect(routeOf(pending)).toMatchObject({ kind: "recorded", machineRouteId: ROUTE_A, phoneActivationPending: true })
    expect(routeOf(pending).fingerprint).toBeUndefined()
    expect(await ledger.markPhoneActivationPending(MACHINE_A)).toEqual(pending)
    const reopened = await openMachineEndpointLedger({ stateDirectory, installationId: INSTALLATION_ID })
    expect(reopened.entries()).toEqual([pending])
    await expect(reopened.confirmPhoneActivationReady({ version: 1, machineId: MACHINE_A,
      installationId: INSTALLATION_ID, machineRouteId: ROUTE_A, fingerprint: "a".repeat(32), daemonInstanceId: "d-1" }))
      .rejects.toThrow("machine endpoint ledger")
    expect(routeOf(await reopened.clearPhoneActivationPendingWithoutPin(MACHINE_A))).not.toHaveProperty("phoneActivationPending")
    const retreated = await openMachineEndpointLedger({ stateDirectory, installationId: INSTALLATION_ID })
    expect(routeOf(retreated.entries()[0]!)).toMatchObject({ kind: "recorded", machineRouteId: ROUTE_A })
    expect(routeOf(retreated.entries()[0]!)).not.toHaveProperty("phoneActivationPending")
    expect(routeOf(retreated.entries()[0]!)).not.toHaveProperty("fingerprint")
    await expect(retreated.clearPhoneActivationPendingWithoutPin(MACHINE_A)).rejects.toThrow("machine endpoint ledger")
  } finally { await rm(stateDirectory, { recursive: true, force: true }) }
})

test("an ambiguous completed write adopts only its exact standing generation", async () => {
  const stateDirectory = await temporaryState()
  let writes = 0
  try {
    const ledger = await openMachineEndpointLedger({
      stateDirectory,
      installationId: INSTALLATION_ID,
      writeDocument: async (path, contents, mode) => {
        writes += 1
        await writeOwnerFile(path, contents, mode)
        throw new Error("directory sync answer was lost")
      },
    })
    await expect(ledger.ensure(MACHINE_A)).resolves.toEqual(awaiting(MACHINE_A))
    expect(writes).toBe(1)

    const restarted = await openMachineEndpointLedger({
      stateDirectory,
      installationId: INSTALLATION_ID,
    })
    expect(restarted.entries()).toEqual([awaiting(MACHINE_A)])
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("an ambiguous write refuses a different standing generation", async () => {
  const stateDirectory = await temporaryState()
  try {
    const ledger = await openMachineEndpointLedger({
      stateDirectory,
      installationId: INSTALLATION_ID,
      writeDocument: async (path, contents, mode) => {
        const standing = JSON.parse(contents)
        standing.machines[0].route = { kind: "recorded", machineRouteId: ROUTE_B }
        await writeOwnerFile(path, `${JSON.stringify(standing)}\n`, mode)
        throw new Error("directory sync answer was lost")
      },
    })
    await expect(ledger.ensure(MACHINE_A)).rejects.toThrow(
      "directory sync answer was lost",
    )
    expect(ledger.entries()).toEqual([])
    await expect(ledger.ensure(MACHINE_B)).rejects.toThrow(
      "machine endpoint ledger",
    )

    const restarted = await openMachineEndpointLedger({
      stateDirectory,
      installationId: INSTALLATION_ID,
    })
    expect(restarted.entries()).toEqual([recorded(MACHINE_A, ROUTE_B)])
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("wrong-installation, duplicate-route, unsafe, and invalid machine state fail closed", async () => {
  const valid = (machines: readonly MachineEndpointIntent[] = []) => ({
    version: 2,
    installationId: INSTALLATION_ID,
    machines,
  })
  for (const document of [
    { ...valid(), unknown: true },
    valid([
      { ...recorded(MACHINE_A, ROUTE_A), unknown: true } as unknown as MachineEndpointIntent,
    ]),
    valid([
      recorded(MACHINE_B, ROUTE_B),
      recorded(MACHINE_A, ROUTE_A),
    ]),
    valid([
      recorded(MACHINE_A, ROUTE_A),
      recorded(MACHINE_A, ROUTE_B),
    ]),
    valid([
      { ...awaiting(MACHINE_A), route: { kind: "awaiting", fingerprint: "a".repeat(32) } } as unknown as MachineEndpointIntent,
    ]),
    valid([recorded("local", ROUTE_A)]),
    valid([recorded(MACHINE_A, "short")]),
    valid([
      { ...recorded(MACHINE_A, ROUTE_A), route: { kind: "recorded", machineRouteId: ROUTE_A, fingerprint: "A".repeat(32) } } as unknown as MachineEndpointIntent,
    ]),
    {
      version: 2,
      installationId: "zyxwvutsrqponmlkjihgfedcba",
      machines: [],
    },
    {
      version: 2,
      installationId: INSTALLATION_ID,
      machines: [
        recorded(MACHINE_A, ROUTE_A),
        recorded(MACHINE_B, ROUTE_A),
      ],
    },
  ]) {
    const stateDirectory = await temporaryState()
    try {
      const path = await writeLedgerFixture(
        stateDirectory,
        `${JSON.stringify(document)}\n`,
      )
      await expect(openMachineEndpointLedger({
        stateDirectory,
        installationId: INSTALLATION_ID,
      })).rejects.toThrow("machine endpoint ledger")
      expect(JSON.parse(await readFile(path, "utf8"))).toEqual(document)
    } finally {
      await rm(stateDirectory, { recursive: true, force: true })
    }
  }

  const broadDirectoryState = await temporaryState()
  try {
    const directory = dirname(machineEndpointLedgerPath(broadDirectoryState))
    await mkdir(directory, { mode: 0o755 })
    await expect(openMachineEndpointLedger({
      stateDirectory: broadDirectoryState,
      installationId: INSTALLATION_ID,
    })).rejects.toThrow("machine endpoint ledger")
  } finally {
    await rm(broadDirectoryState, { recursive: true, force: true })
  }

  const linkedDirectoryState = await temporaryState()
  const linkedDirectoryTarget = await temporaryState()
  try {
    await symlink(
      linkedDirectoryTarget,
      dirname(machineEndpointLedgerPath(linkedDirectoryState)),
    )
    await expect(openMachineEndpointLedger({
      stateDirectory: linkedDirectoryState,
      installationId: INSTALLATION_ID,
    })).rejects.toThrow("machine endpoint ledger")
  } finally {
    await rm(linkedDirectoryState, { recursive: true, force: true })
    await rm(linkedDirectoryTarget, { recursive: true, force: true })
  }

  const broadState = await temporaryState()
  try {
    const path = await writeLedgerFixture(broadState, JSON.stringify({
      version: 2,
      installationId: INSTALLATION_ID,
      machines: [],
    }), 0o644)
    await chmod(path, 0o644)
    await expect(openMachineEndpointLedger({
      stateDirectory: broadState,
      installationId: INSTALLATION_ID,
    })).rejects.toThrow("machine endpoint ledger")
  } finally {
    await rm(broadState, { recursive: true, force: true })
  }

  const linkedState = await temporaryState()
  try {
    const path = await writeLedgerFixture(linkedState, JSON.stringify({
      version: 2,
      installationId: INSTALLATION_ID,
      machines: [],
    }))
    await link(path, join(linkedState, "second-link"))
    await expect(openMachineEndpointLedger({
      stateDirectory: linkedState,
      installationId: INSTALLATION_ID,
    })).rejects.toThrow("machine endpoint ledger")
  } finally {
    await rm(linkedState, { recursive: true, force: true })
  }

  const freshState = await temporaryState()
  try {
    const ledger = await openMachineEndpointLedger({
      stateDirectory: freshState,
      installationId: INSTALLATION_ID,
    })
    await expect(ledger.ensure("not a canonical machine"))
      .rejects.toThrow("machine endpoint ledger")
    expect(await Bun.file(machineEndpointLedgerPath(freshState)).exists()).toBe(false)
  } finally {
    await rm(freshState, { recursive: true, force: true })
  }
})

test("opening removes a bounded interrupted atomic write before use", async () => {
  const stateDirectory = await temporaryState()
  const directory = dirname(machineEndpointLedgerPath(stateDirectory))
  const interrupted = join(
    directory,
    "ledger-v2.json.00000000-0000-4000-8000-000000000000.tmp",
  )
  try {
    await mkdir(directory, { mode: 0o700 })
    await writeFile(interrupted, "partial", { mode: 0o600 })
    const ledger = await openMachineEndpointLedger({
      stateDirectory,
      installationId: INSTALLATION_ID,
    })

    expect(ledger.entries()).toEqual([])
    expect(await Bun.file(interrupted).exists()).toBe(false)
    expect(await Bun.file(machineEndpointLedgerPath(stateDirectory)).exists()).toBe(false)
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("corrupt and oversized documents fail without replacement", async () => {
  for (const contents of ["not json", " ".repeat(256 * 1024 + 1)]) {
    const stateDirectory = await temporaryState()
    try {
      const path = await writeLedgerFixture(stateDirectory, contents)
      await expect(openMachineEndpointLedger({
        stateDirectory,
        installationId: INSTALLATION_ID,
      })).rejects.toThrow("machine endpoint ledger")
      expect(await readFile(path, "utf8")).toBe(contents)
    } finally {
      await rm(stateDirectory, { recursive: true, force: true })
    }
  }
})


test("a matching visible ledger cannot acknowledge a failed durability barrier", async () => {
  const stateDirectory = await temporaryState()
  try {
    const ledger = await openMachineEndpointLedger({
      stateDirectory,
      installationId: INSTALLATION_ID,
      syncDirectory: async (directory) => {
        if (directory === dirname(machineEndpointLedgerPath(stateDirectory))) {
          throw new Error("directory remains unsynced")
        }
      },
      writeDocument: async (path, contents, mode) => {
        await writeOwnerFile(path, contents, mode)
        throw new Error("directory sync answer was lost")
      },
    })
    await expect(ledger.ensure(MACHINE_A)).rejects.toThrow()
    expect(ledger.entries()).toEqual([])
    await expect(ledger.ensure(MACHINE_B)).rejects.toThrow("machine endpoint ledger")
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})


test("one daemon ledger owner joins route and pin writers without catalog reads retiring a live temporary file", async () => {
  const stateDirectory = await temporaryState()
  const pinStaged = Promise.withResolvers<void>()
  const releasePin = Promise.withResolvers<void>()
  let holdNextWrite = false
  try {
    const owner = createMachineEndpointLedgerOwner({
      stateDirectory,
      writeDocument: (path, contents, mode) => writeOwnerFile(path, contents, mode, undefined, async () => {
        if (!holdNextWrite) return
        holdNextWrite = false
        pinStaged.resolve()
        await releasePin.promise
      }),
    })
    const first = owner.forInstallation(INSTALLATION_ID)
    const second = owner.forInstallation(INSTALLATION_ID)
    expect(second).toBe(first)
    const [recordedA, recordedB] = await Promise.all([
      first.then(async ledger => { await ledger.ensure(MACHINE_A); return ledger.recordRoute(MACHINE_A, ROUTE_A) }),
      second.then(async ledger => { await ledger.ensure(MACHINE_B); return ledger.recordRoute(MACHINE_B, ROUTE_B) }),
    ])
    const ledger = await first
    expect(ledger.entries()).toEqual([recordedA, recordedB])
    const binding = (entry: MachineEndpointIntent, fingerprint: string) => ({
      version: 1 as const, machineId: entry.machineId, installationId: INSTALLATION_ID,
      machineRouteId: recordedRouteOf(entry)!, fingerprint, daemonInstanceId: "d-1",
    })
    holdNextWrite = true
    const pinA = ledger.confirmBinding(binding(recordedA, "a".repeat(32)))
    await pinStaged.promise
    const temporaryFiles = () => readdir(dirname(machineEndpointLedgerPath(stateDirectory)))
      .then(names => names.filter(name => name.endsWith(".tmp")))
    const beforeCatalog = await temporaryFiles()
    expect(beforeCatalog).toHaveLength(1)
    const catalogLedger = await owner.forInstallation(INSTALLATION_ID)
    expect(catalogLedger).toBe(ledger)
    expect(await machinePhoneCatalog({
      installationId: INSTALLATION_ID, relayUrl: "wss://relay.example/hosts",
      intents: catalogLedger.entries(), bindingFor: async () => undefined,
    })).toEqual([])
    expect(await temporaryFiles()).toEqual(beforeCatalog)
    const pinB = (await owner.forInstallation(INSTALLATION_ID))
      .confirmBinding(binding(recordedB, "b".repeat(32)))
    releasePin.resolve()
    await Promise.all([pinA, pinB])
    expect(await temporaryFiles()).toEqual([])
    const catalog = await machinePhoneCatalog({
      installationId: INSTALLATION_ID, relayUrl: "wss://relay.example/hosts",
      intents: (await owner.forInstallation(INSTALLATION_ID)).entries(), bindingFor: async () => undefined,
    })
    expect(catalog.map(entry => entry.machineId)).toEqual([MACHINE_A, MACHINE_B])
    const restarted = await openMachineEndpointLedger({ stateDirectory, installationId: INSTALLATION_ID })
    expect(restarted.entries()).toEqual([
      { ...recordedA, route: { ...routeOf(recordedA), fingerprint: "a".repeat(32) } },
      { ...recordedB, route: { ...routeOf(recordedB), fingerprint: "b".repeat(32) } },
    ])
  } finally {
    releasePin.resolve()
    await rm(stateDirectory, { recursive: true, force: true })
  }
})
