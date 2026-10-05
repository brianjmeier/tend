import { expect, test } from "bun:test"
import { chmod, link, lstat, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

import {
  createMachineEndpointLedgerOwner,
  machineEndpointLedgerPath,
  openMachineEndpointLedger,
  type MachineEndpointIntent,
} from "./machine-endpoint-ledger"
import { machinePhoneCatalog } from "./machine-phone-catalog"
import { writeOwnerFile } from "../state/owner-file"

const INSTALLATION_ID = "abcdefghijklmnopqrstuvwxyz"
const MACHINE_A = "brian@dev-a.internal"
const MACHINE_B = "brian@dev-b.internal"
const ROUTE_A = "bcdefghijklmnopqrstuvwxyza"
const ROUTE_B = "cdefghijklmnopqrstuvwxyzab"
const SECRET_A = "11".repeat(32)
const SECRET_B = "22".repeat(32)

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

const intent = (
  machineId: string,
  machineRouteId: string,
  secret: string,
  enrolled = false,
): MachineEndpointIntent => ({
  machineId,
  installationId: INSTALLATION_ID,
  machineRouteId,
  generation: 0,
  secret,
  enrolled,
})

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
      mintIdentity: () => ({ id: ROUTE_A, secret: SECRET_A }),
    })
    await expect(reopened.ensure(MACHINE_A)).resolves.toEqual(
      intent(MACHINE_A, ROUTE_A, SECRET_A),
    )
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("concurrent ensures mint one durable tuple per canonical machine and reuse it after restart", async () => {
  const stateDirectory = await temporaryState()
  const minted = [
    { id: ROUTE_A, secret: SECRET_A },
    { id: ROUTE_B, secret: SECRET_B },
  ]
  let mintCalls = 0
  try {
    const ledger = await openMachineEndpointLedger({
      stateDirectory,
      installationId: INSTALLATION_ID,
      mintIdentity: () => minted[mintCalls++]!,
    })
    const [left, right] = await Promise.all([
      ledger.ensure(MACHINE_A),
      ledger.ensure(MACHINE_A),
    ])
    expect(left).toEqual(intent(MACHINE_A, ROUTE_A, SECRET_A))
    expect(right).toEqual(left)
    expect(mintCalls).toBe(1)
    expect(await ledger.ensure(MACHINE_B)).toEqual(
      intent(MACHINE_B, ROUTE_B, SECRET_B),
    )

    const path = machineEndpointLedgerPath(stateDirectory)
    const metadata = await lstat(path)
    expect(metadata.mode & 0o777).toBe(0o600)
    expect(metadata.nlink).toBe(1)
    const document = JSON.parse(await readFile(path, "utf8"))
    expect(document.machines.map((entry: { machineId: string }) => entry.machineId)).toEqual([
      MACHINE_A,
      MACHINE_B,
    ])

    const restarted = await openMachineEndpointLedger({
      stateDirectory,
      installationId: INSTALLATION_ID,
      mintIdentity: () => {
        throw new Error("restart must not mint")
      },
    })
    expect(await restarted.ensure(MACHINE_A)).toEqual(left)
    expect(restarted.entries()).toEqual([left, intent(MACHINE_B, ROUTE_B, SECRET_B)])
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("persisted machine order is code-unit stable across locales", async () => {
  const stateDirectory = await temporaryState()
  const upper = "A@dev.internal"
  const lower = "a@dev.internal"
  let mintCalls = 0
  try {
    const ledger = await openMachineEndpointLedger({
      stateDirectory,
      installationId: INSTALLATION_ID,
      mintIdentity: () => [
        { id: ROUTE_A, secret: SECRET_A },
        { id: ROUTE_B, secret: SECRET_B },
      ][mintCalls++]!,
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

test("only the exact staged tuple can become enrolled and that receipt survives restart", async () => {
  const stateDirectory = await temporaryState()
  try {
    const ledger = await openMachineEndpointLedger({
      stateDirectory,
      installationId: INSTALLATION_ID,
      mintIdentity: () => ({ id: ROUTE_A, secret: SECRET_A }),
    })
    const staged = await ledger.ensure(MACHINE_A)
    await expect(ledger.confirmEnrollment({
      ...staged,
      secret: SECRET_B,
    })).rejects.toThrow("machine endpoint ledger")
    const enrolled = await ledger.confirmEnrollment(staged)
    expect(enrolled).toEqual({ ...staged, enrolled: true })
    expect(await ledger.confirmEnrollment(staged)).toEqual(enrolled)

    const restarted = await openMachineEndpointLedger({
      stateDirectory,
      installationId: INSTALLATION_ID,
    })
    expect(restarted.entries()).toEqual([enrolled])
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("a verified machine seal pin survives restart and refuses another route", async () => {
  const stateDirectory = await temporaryState()
  try {
    const ledger = await openMachineEndpointLedger({ stateDirectory, installationId: INSTALLATION_ID, mintIdentity: () => ({ id: ROUTE_A, secret: SECRET_A }) })
    const staged = await ledger.ensure(MACHINE_A)
    const binding = { version: 1 as const, machineId: MACHINE_A, installationId: INSTALLATION_ID, machineRouteId: ROUTE_A, fingerprint: "a".repeat(32), daemonInstanceId: "d-1" }
    await expect(ledger.confirmBinding(binding)).rejects.toThrow("machine endpoint ledger")
    await ledger.confirmEnrollment(staged)
    await expect(ledger.confirmBinding({ ...binding, machineRouteId: ROUTE_B })).rejects.toThrow("machine endpoint ledger")
    expect(await ledger.confirmBinding(binding)).toEqual({ ...staged, enrolled: true, fingerprint: binding.fingerprint })
    const reopened = await openMachineEndpointLedger({ stateDirectory, installationId: INSTALLATION_ID })
    expect(reopened.entries()).toEqual([{ ...staged, enrolled: true, fingerprint: binding.fingerprint }])
  } finally { await rm(stateDirectory, { recursive: true, force: true }) }
})

test("a pending phone activation hides a saved pin across restart until the exact normal binding is confirmed", async () => {
  const stateDirectory = await temporaryState()
  try {
    const ledger = await openMachineEndpointLedger({ stateDirectory, installationId: INSTALLATION_ID,
      mintIdentity: () => ({ id: ROUTE_A, secret: SECRET_A }) })
    const staged = await ledger.ensure(MACHINE_A)
    await expect(ledger.markPhoneActivationPending(MACHINE_A)).rejects.toThrow("machine endpoint ledger")
    await ledger.confirmEnrollment(staged)
    const old = { version: 1 as const, machineId: MACHINE_A, installationId: INSTALLATION_ID,
      machineRouteId: ROUTE_A, fingerprint: "a".repeat(32), daemonInstanceId: "d-1" }
    await ledger.confirmBinding(old)
    expect(await ledger.markPhoneActivationPending(MACHINE_A)).toMatchObject({ phoneActivationPending: true,
      fingerprint: old.fingerprint })
    const restarted = await openMachineEndpointLedger({ stateDirectory, installationId: INSTALLATION_ID })
    expect(restarted.entries()[0]?.phoneActivationPending).toBe(true)
    const next = { ...old, fingerprint: "b".repeat(32), daemonInstanceId: "d-2" }
    await restarted.confirmBinding(next)
    await expect(restarted.clearPhoneActivationPendingWithoutPin(MACHINE_A)).rejects.toThrow("machine endpoint ledger")
    expect(restarted.entries()[0]).toMatchObject({ phoneActivationPending: true, fingerprint: next.fingerprint })
    await expect(restarted.confirmPhoneActivationReady(old)).rejects.toThrow("machine endpoint ledger")
    await expect(restarted.confirmPhoneActivationReady({ ...next, machineRouteId: ROUTE_B })).rejects.toThrow("machine endpoint ledger")
    expect(await restarted.confirmPhoneActivationReady(next)).not.toHaveProperty("phoneActivationPending")
    const final = await openMachineEndpointLedger({ stateDirectory, installationId: INSTALLATION_ID })
    expect(final.entries()[0]).toMatchObject({ fingerprint: next.fingerprint, enrolled: true })
    expect(final.entries()[0]).not.toHaveProperty("phoneActivationPending")
  } finally { await rm(stateDirectory, { recursive: true, force: true }) }
})

test("first phone activation durably fences an enrolled route before it has a pin", async () => {
  const stateDirectory = await temporaryState()
  try {
    const ledger = await openMachineEndpointLedger({ stateDirectory, installationId: INSTALLATION_ID,
      mintIdentity: () => ({ id: ROUTE_A, secret: SECRET_A }) })
    const staged = await ledger.ensure(MACHINE_A)
    await ledger.confirmEnrollment(staged)
    const pending = await ledger.markPhoneActivationPending(MACHINE_A)
    expect(pending).toMatchObject({ enrolled: true, phoneActivationPending: true })
    expect(pending.fingerprint).toBeUndefined()
    expect(await ledger.markPhoneActivationPending(MACHINE_A)).toEqual(pending)
    const reopened = await openMachineEndpointLedger({ stateDirectory, installationId: INSTALLATION_ID })
    expect(reopened.entries()).toEqual([pending])
    await expect(reopened.confirmPhoneActivationReady({ version: 1, machineId: MACHINE_A,
      installationId: INSTALLATION_ID, machineRouteId: ROUTE_A, fingerprint: "a".repeat(32), daemonInstanceId: "d-1" }))
      .rejects.toThrow("machine endpoint ledger")
    expect(await reopened.clearPhoneActivationPendingWithoutPin(MACHINE_A)).not.toHaveProperty("phoneActivationPending")
    const retreated = await openMachineEndpointLedger({ stateDirectory, installationId: INSTALLATION_ID })
    expect(retreated.entries()[0]).toMatchObject({ enrolled: true, machineRouteId: ROUTE_A })
    expect(retreated.entries()[0]).not.toHaveProperty("phoneActivationPending")
    expect(retreated.entries()[0]).not.toHaveProperty("fingerprint")
    await expect(retreated.clearPhoneActivationPendingWithoutPin(MACHINE_A)).rejects.toThrow("machine endpoint ledger")
  } finally { await rm(stateDirectory, { recursive: true, force: true }) }
})

test("an unenrolled machine cannot carry a saved phone pin", async () => {
  const stateDirectory = await temporaryState()
  try {
    await writeLedgerFixture(stateDirectory, JSON.stringify({ version: 1, installationId: INSTALLATION_ID, machines: [{ ...intent(MACHINE_A, ROUTE_A, SECRET_A), fingerprint: "a".repeat(32) }] }))
    await expect(openMachineEndpointLedger({ stateDirectory, installationId: INSTALLATION_ID })).rejects.toThrow("machine endpoint ledger")
  } finally { await rm(stateDirectory, { recursive: true, force: true }) }
})

test("an ambiguous completed write adopts only its exact standing generation", async () => {
  const stateDirectory = await temporaryState()
  let writes = 0
  try {
    const ledger = await openMachineEndpointLedger({
      stateDirectory,
      installationId: INSTALLATION_ID,
      mintIdentity: () => ({ id: ROUTE_A, secret: SECRET_A }),
      writeDocument: async (path, contents, mode) => {
        writes += 1
        await writeOwnerFile(path, contents, mode)
        throw new Error("directory sync answer was lost")
      },
    })
    await expect(ledger.ensure(MACHINE_A)).resolves.toEqual(
      intent(MACHINE_A, ROUTE_A, SECRET_A),
    )
    expect(writes).toBe(1)

    const restarted = await openMachineEndpointLedger({
      stateDirectory,
      installationId: INSTALLATION_ID,
    })
    expect(restarted.entries()).toEqual([
      intent(MACHINE_A, ROUTE_A, SECRET_A),
    ])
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
      mintIdentity: () => ({ id: ROUTE_A, secret: SECRET_A }),
      writeDocument: async (path, contents, mode) => {
        const standing = JSON.parse(contents)
        standing.machines[0].machineRouteId = ROUTE_B
        standing.machines[0].secret = SECRET_B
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
    expect(restarted.entries()).toEqual([
      intent(MACHINE_A, ROUTE_B, SECRET_B),
    ])
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("wrong-installation, duplicate-route, unsafe, and invalid machine state fail closed", async () => {
  const valid = (machines: readonly MachineEndpointIntent[] = []) => ({
    version: 1,
    installationId: INSTALLATION_ID,
    machines,
  })
  for (const document of [
    { ...valid(), unknown: true },
    valid([
      { ...intent(MACHINE_A, ROUTE_A, SECRET_A), unknown: true } as MachineEndpointIntent,
    ]),
    valid([
      intent(MACHINE_B, ROUTE_B, SECRET_B),
      intent(MACHINE_A, ROUTE_A, SECRET_A),
    ]),
    valid([
      intent(MACHINE_A, ROUTE_A, SECRET_A),
      intent(MACHINE_A, ROUTE_B, SECRET_B),
    ]),
    valid([intent("local", ROUTE_A, SECRET_A)]),
    valid([intent(MACHINE_A, "short", SECRET_A)]),
    valid([intent(MACHINE_A, ROUTE_A, "short")]),
    {
      version: 1,
      installationId: "zyxwvutsrqponmlkjihgfedcba",
      machines: [],
    },
    {
      version: 1,
      installationId: INSTALLATION_ID,
      machines: [
        intent(MACHINE_A, ROUTE_A, SECRET_A),
        intent(MACHINE_B, ROUTE_A, SECRET_B),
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
      version: 1,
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
      version: 1,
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
    "ledger-v1.json.00000000-0000-4000-8000-000000000000.tmp",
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
      mintIdentity: () => ({ id: ROUTE_A, secret: SECRET_A }),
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


test("one daemon ledger owner joins enrollment and pin writers without catalog reads retiring a live temporary file", async () => {
  const stateDirectory = await temporaryState()
  const pinStaged = Promise.withResolvers<void>()
  const releasePin = Promise.withResolvers<void>()
  let holdNextWrite = false
  let mintCalls = 0
  try {
    const owner = createMachineEndpointLedgerOwner({
      stateDirectory,
      mintIdentity: () => [
        { id: ROUTE_A, secret: SECRET_A },
        { id: ROUTE_B, secret: SECRET_B },
      ][mintCalls++]!,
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
    const [enrolledA, enrolledB] = await Promise.all([
      first.then(async ledger => ledger.confirmEnrollment(await ledger.ensure(MACHINE_A))),
      second.then(async ledger => ledger.confirmEnrollment(await ledger.ensure(MACHINE_B))),
    ])
    const ledger = await first
    expect(ledger.entries()).toEqual([enrolledA, enrolledB])
    const binding = (entry: MachineEndpointIntent, fingerprint: string) => ({
      version: 1 as const, machineId: entry.machineId, installationId: INSTALLATION_ID,
      machineRouteId: entry.machineRouteId, fingerprint, daemonInstanceId: "d-1",
    })
    holdNextWrite = true
    const pinA = ledger.confirmBinding(binding(enrolledA, "a".repeat(32)))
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
      .confirmBinding(binding(enrolledB, "b".repeat(32)))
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
      { ...enrolledA, fingerprint: "a".repeat(32) },
      { ...enrolledB, fingerprint: "b".repeat(32) },
    ])
  } finally {
    releasePin.resolve()
    await rm(stateDirectory, { recursive: true, force: true })
  }
})
