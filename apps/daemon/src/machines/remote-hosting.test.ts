import { carryHostingWithoutSteps } from "../test-support/carry-hosting"
import { testIds } from "../test-support/ids"
import { beforeEach as beforeRuntime, afterEach as afterRuntime } from "bun:test"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { bootTestHosting, fingerprintTestDirectories, startTestHosting } from "../test-support/test-daemon"
import { testClock } from "../../../../packages/protocol/src/test-clock"
let runtime: DaemonRuntime
let expectedRecoveryFailures = 0
beforeRuntime(() => { runtime = createDaemonRuntime(); expectedRecoveryFailures = 0 })
afterRuntime(async () => {
  if (expectedRecoveryFailures === 0) return runtime.dispose()
  const failure = await runtime.dispose().catch(error => error)
  expect(failure).toBeInstanceOf(AggregateError)
  const flatten = (error: unknown): unknown[] => error instanceof AggregateError
    ? error.errors.flatMap(flatten) : [error]
  const failures = flatten(failure)
  expect(failures).toHaveLength(expectedRecoveryFailures)
  for (const error of failures) expect(error).toMatchObject({ message: "The hosted station transfer was refused." })
})
import { afterEach, describe, expect, test } from "bun:test"
import * as fsPromises from "node:fs/promises"
import {
  cp,
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises"
import { basename, dirname, join } from "node:path"

import type { StationHost } from "../stations/station-hosting"
import { digestEncodedStationTransferFiles } from "../stations/station-transfer"
import { stationChangeLimits, createStationChangeLog } from "../stations/station-change-log"
import { DEFAULT_MAXIMUM_HOSTED_BYTES, DEFAULT_MAXIMUM_HOSTED_FILES, carryStepRunner, nodeCarryFilesystem, startRemoteHostingController, type CarryFilesystem, type CarryRunner, type HostedDecoder, type HostedFilesystem } from "./remote-hosting"
import { carriedTreeDigest, sha256Hex } from "../stations/carried-tree"
import { launchEnvironmentOf } from "../runtime/launch-environment"
import { TransferNotHeld } from "../../../../packages/protocol/src/station-refusals"
import { openStateWriter, type StateWriter } from "../state/state-writer"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const running: Array<{ host: StationHost; writer: StateWriter; root: string }> = []

afterEach(async () => {
  for (const entry of running.splice(0)) {
    await entry.host.stop()
    await entry.writer.close()
    await rm(entry.root, { recursive: true, force: true })
  }
})

const source = (title: string) => `
import { defineStation, ssh, type Terminal } from "tend"
const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("remote-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake", "attach"] }),
}
export default defineStation({ starterBoard: "blank", childRoles: [],
  id: "workers",
  title: ${JSON.stringify(title)},
  machine: ssh({ host: "dev-brian", terminal }),
})
`

const interposedFilesystem = () => {
  const hooks: {
    open?: typeof fsPromises.open
    rename?: typeof fsPromises.rename
    readdir?: (...args: Parameters<typeof fsPromises.readdir>) => ReturnType<typeof fsPromises.readdir>
  } = {}
  const filesystem: HostedFilesystem = {
    open: ((...args: Parameters<typeof fsPromises.open>) => (hooks.open ?? fsPromises.open)(...args)) as typeof fsPromises.open,
    rename: (...args) => (hooks.rename ?? fsPromises.rename)(...args),
    readdir: ((...args: Parameters<typeof fsPromises.readdir>) => (hooks.readdir ?? fsPromises.readdir)(...args)) as typeof fsPromises.readdir,
  }
  return { hooks, filesystem }
}

const openWorld = async (syncManifestDirectory?: (directory: string) => Promise<void>, maximumFiles?: number, maximumBytes?: number, decode?: HostedDecoder, clock = testClock({ startsAt: 0 })) => {
  const root = await temporary.create("tend-remote-host-rpc-")
  const stateDirectory = join(root, "state")
  const stationsRoot = join(stateDirectory, "hosted-stations")
  await mkdir(stationsRoot, { mode: 0o700, recursive: true })
  const machineId = "brian@dev.internal"
  const changes = createStationChangeLog({ scope: runtime.scope("services"), stateDirectory, clock: testClock({ startsAt: 0 }) })
  const { hooks, filesystem } = interposedFilesystem()
  const { writer, host } = await bootTestHosting({ runtime, stationsRoot, stateDirectory, machineId, hosting: { changes, timers: clock.timers } })
  const controller = startRemoteHostingController({ carry: carryHostingWithoutSteps(), randomId: testIds(0), runtime,
    stateDirectory,
    stationsRoot,
    machineId,
    hosting: host,
    writer,
    syncManifestDirectory,
    changes,
    maximumFiles,
    maximumBytes,
    filesystem,
    decode,
  })
  running.push({ root, host, writer })
  return { root, stateDirectory, stationsRoot, writer, host, controller, machineId, changes, hooks, filesystem }
}

const restart = (world: Awaited<ReturnType<typeof openWorld>>) =>
  startRemoteHostingController({ carry: carryHostingWithoutSteps(), randomId: testIds(0), runtime,
    stateDirectory: world.stateDirectory,
    stationsRoot: world.stationsRoot,
    machineId: world.machineId,
    hosting: world.host,
    writer: world.writer,
    filesystem: world.filesystem,
  })

const syncInput = (machineId: string, fingerprint: string, title: string) => {
  const files = [
    {
      path: "tend.station.ts",
      contents: Buffer.from(source(title)).toString("base64"),
    },
  ]
  return {
    machineId,
    stationId: "workers",
    fingerprint,
    transferDigest: digestEncodedStationTransferFiles(files),
    files,
  }
}

const activationInput = (input: ReturnType<typeof syncInput>) => ({
  machineId: input.machineId,
  stationId: input.stationId,
  fingerprint: input.fingerprint,
  transferDigest: input.transferDigest,
})

const failNextDirectorySync = () => {
  let armed: { directory: string; error: Error } | undefined
  let failed = false
  return {
    arm: (directory: string, error: Error) => { armed = { directory, error }; failed = false },
    sync: async (directory: string) => {
      const handle = await fsPromises.open(directory, "r")
      try {
        if (armed?.directory === directory) {
          const error = armed.error
          armed = undefined
          failed = true
          throw error
        }
        await handle.sync()
      } finally { await handle.close() }
    },
    restore: () => { armed = undefined },
    failed: () => failed,
  }
}

test("a carry step runs on the launch environment, its authored environment laid over it", async () => {
  const directory = await temporary.create("tend-carry-launch-")
  try {
    const run = carryStepRunner(launchEnvironmentOf({ PATH: "/launch/bin:/usr/bin:/bin", LAUNCH_ONLY: "kept", AUTHORED: "launch" }))
    const result = await run({
      command: `printf '%s|%s|%s' "$PATH" "$LAUNCH_ONLY" "$AUTHORED" >&2`,
      cwd: directory,
      environment: { AUTHORED: "step" },
      signal: new AbortController().signal,
    })
    expect(result).toEqual({ exitCode: 0, stderr: "/launch/bin:/usr/bin:/bin|kept|step" })
  } finally { await rm(directory, { recursive: true, force: true }) }
})

describe("remote host.sync + host.activate", () => {
  test("a complete fingerprinted directory activates exactly once and replay is idempotent", async () => {
    const { writer, host, controller, machineId } = await openWorld()
    const input = syncInput(machineId, "fp-1", "Remote workers")

    expect(await controller.sync(input)).toEqual({
      fingerprint: "fp-1",
      transferDigest: input.transferDigest,
      activeFingerprint: null,
    })
    const first = await controller.activate({
      machineId,
      stationId: "workers",
      fingerprint: "fp-1",
      transferDigest: input.transferDigest,
    })
    expect(writer.current().stations[0]?.title).toBe("Remote workers")
    expect(host.declaredFacts("workers")).toEqual({
      machine: machineId,
      terminal: "fake",
    })

    expect(await controller.sync(input)).toEqual({
      fingerprint: "fp-1",
      transferDigest: input.transferDigest,
      activeFingerprint: "fp-1",
    })
    const replay = await controller.activate({
      machineId,
      stationId: "workers",
      fingerprint: "fp-1",
      transferDigest: input.transferDigest,
    })
    expect(replay).toEqual(first)
    expect(writer.current().revision).toBe(first.revision)
  })

  test("sync and activation share the same inclusive file bound, 4,096 by default, which a caller may only reduce", async () => {
    expect(DEFAULT_MAXIMUM_HOSTED_FILES).toBe(4_096)
    const maximumFiles = 8
    const { controller, machineId, stateDirectory, stationsRoot, host, writer } = await openWorld(undefined, maximumFiles)
    for (const raised of [{ maximumFiles: DEFAULT_MAXIMUM_HOSTED_FILES + 1 }, { maximumBytes: DEFAULT_MAXIMUM_HOSTED_BYTES + 1 }]) {
      expect(() => startRemoteHostingController({ carry: carryHostingWithoutSteps(), randomId: testIds(0), runtime, stateDirectory, stationsRoot, machineId, hosting: host, writer, ...raised }))
        .toThrow("A hosted transfer bound may only reduce the product's.")
    }
    const files = [
      {
        path: "tend.station.ts",
        contents: Buffer.from(source("Boundary workers")).toString("base64"),
      },
      ...Array.from({ length: maximumFiles - 1 }, (_, index) => ({
        path: `fixture-${index.toString().padStart(4, "0")}.txt`,
        contents: "",
      })),
    ]
    const input = {
      machineId,
      stationId: "workers",
      fingerprint: "fp-boundary",
      transferDigest: digestEncodedStationTransferFiles(files),
      files,
    }

    await expect(controller.sync(input)).resolves.toEqual({
      fingerprint: input.fingerprint,
      transferDigest: input.transferDigest,
      activeFingerprint: null,
    })
    await expect(controller.activate(activationInput(input))).resolves.toEqual({
      fingerprint: input.fingerprint,
      transferDigest: input.transferDigest,
      revision: expect.any(Number),
    })

    const overBoundFiles = [
      ...files,
      { path: "one-too-many.txt", contents: "" },
    ]
    await expect(
      controller.sync({
        ...input,
        fingerprint: "fp-over-bound",
        transferDigest: digestEncodedStationTransferFiles(overBoundFiles),
        files: overBoundFiles,
      }),
    ).rejects.toThrow("The hosted station transfer was refused.")
  })

  test("sync refuses a transfer one byte past its inclusive aggregate byte bound, 64 MiB by default, before decoding past it, in either order, and writes nothing", async () => {
    expect(DEFAULT_MAXIMUM_HOSTED_BYTES).toBe(64 * 1024 * 1024)
    let produced = 0
    const countingDecoder: HostedDecoder = (encoded) => {
      const bytes = Buffer.from(encoded, "base64")
      produced += bytes.byteLength
      return bytes
    }
    const { controller, machineId, stationsRoot } = await openWorld(undefined, undefined, 3, countingDecoder)
    const filling = { path: "tend.station.ts", contents: "AAAA" }
    const overflowing = { path: "one-too-many.bin", contents: "AA==" }
    const huge = { path: "huge.bin", contents: Buffer.alloc(1024 * 1024).toString("base64") }
    const transfer = (files: readonly { path: string; contents: string }[], fingerprint: string) =>
      ({ machineId, stationId: "workers", fingerprint, transferDigest: digestEncodedStationTransferFiles(files), files })

    await expect(controller.sync(transfer([filling, overflowing], "fp-over-byte-bound")))
      .rejects.toThrow("The hosted station transfer was refused.")
    await expect(controller.sync(transfer([overflowing, filling], "fp-over-byte-bound-reversed")))
      .rejects.toThrow("The hosted station transfer was refused.")
    produced = 0
    await expect(controller.sync(transfer([filling, huge], "fp-over-byte-bound-huge")))
      .rejects.toThrow("The hosted station transfer was refused.")
    expect(produced).toBe(3)
    produced = 0
    await expect(controller.sync(transfer([huge], "fp-huge-alone")))
      .rejects.toThrow("The hosted station transfer was refused.")
    expect(produced).toBe(0)
    await expect(controller.sync(transfer([filling], "fp-at-byte-bound"))).resolves.toMatchObject({ fingerprint: "fp-at-byte-bound" })
    expect(await readdir(stationsRoot)).toEqual([])
  })

  test("host.sync refuses bytes whose canonical digest does not match the declared transfer", async () => {
    const { stationsRoot, controller, machineId } = await openWorld()
    const input = syncInput(machineId, "fp-1", "Remote workers")

    await expect(
      controller.sync({
        ...input,
        transferDigest: "0".repeat(64),
      }),
    ).rejects.toThrow("The hosted station transfer was refused.")
    expect(await readdir(stationsRoot)).toEqual([])
  })

  test("host.activate refuses staged bytes changed after sync", async () => {
    const { stateDirectory, stationsRoot, writer, controller, machineId } =
      await openWorld()
    const input = syncInput(machineId, "fp-1", "Authorized")
    await controller.sync(input)
    const [stagedName] = await readdir(join(stateDirectory, "hosted-staging"))
    if (stagedName === undefined) throw new Error("expected a staged generation")
    await writeFile(
      join(stateDirectory, "hosted-staging", stagedName, "tend.station.ts"),
      source("Tampered"),
    )

    await expect(controller.activate(activationInput(input))).rejects.toThrow(
      "The hosted station transfer was refused.",
    )
    expect(await readdir(stationsRoot)).toEqual([])
    expect(writer.current().stations).toEqual([])
  })

  test("host.activate refuses an inode switched between validation and read", async () => {
    const { root, stateDirectory, stationsRoot, writer, controller, machineId, hooks } =
      await openWorld()
    const input = syncInput(machineId, "fp-1", "Authorized")
    await controller.sync(input)
    const [stagedName] = await readdir(join(stateDirectory, "hosted-staging"))
    if (stagedName === undefined) throw new Error("expected a staged generation")
    const stagedFile = join(
      stateDirectory,
      "hosted-staging",
      stagedName,
      "tend.station.ts",
    )
    const victim = join(root, "same-bytes-victim.ts")
    await writeFile(victim, source("Authorized"), { mode: 0o600 })
    let switched = false
    hooks.open = (async (path: string, flags?: string | number, mode?: number) => {
      if (!switched && String(path) === stagedFile) {
        switched = true
        await rm(stagedFile)
        await symlink(victim, stagedFile)
      }
      return fsPromises.open(path, flags, mode)
    }) as typeof fsPromises.open
    let activationError: unknown
    try {
      await controller.activate(activationInput(input))
    } catch (error) {
      activationError = error
    }

    expect(switched).toBe(true)
    expect(activationError).toBeInstanceOf(Error)
    expect((activationError as Error).message).toBe(
      "The hosted station transfer was refused.",
    )
    expect(await readdir(stationsRoot)).toEqual([])
    expect(writer.current().stations).toEqual([])
    expect(await readFile(victim, "utf8")).toBe(source("Authorized"))
  })

  test("host.activate rolls back when the staged root is swapped at promotion", async () => {
    const world = await openWorld()
    const first = syncInput(world.machineId, "fp-1", "Version one")
    const second = syncInput(world.machineId, "fp-2", "Version two")
    await world.controller.sync(first)
    await world.controller.activate(activationInput(first))
    await world.controller.sync(second)

    const stagingRoot = join(world.stateDirectory, "hosted-staging")
    const stagedName = (await readdir(stagingRoot)).find((name) =>
      /^[0-9a-f]{64}$/.test(name),
    )
    if (stagedName === undefined) throw new Error("expected a staged generation")
    const staged = join(stagingRoot, stagedName)
    const substituted = join(world.root, "substituted-generation")
    const inspected = join(world.root, "inspected-generation")
    const active = join(world.stationsRoot, "workers")
    await cp(staged, substituted, { recursive: true })
    await writeFile(
      join(substituted, "tend.station.ts"),
      source("Substituted"),
      { mode: 0o600 },
    )

    let swapped = false
    world.hooks.rename = async (from, to) => {
      if (!swapped && String(from) === staged && String(to) === active) {
        swapped = true
        await rename(staged, inspected)
        await rename(substituted, staged)
      }
      return rename(from, to)
    }
    let activationError: unknown
    try {
      await world.controller.activate(activationInput(second))
    } catch (error) {
      activationError = error
    }

    expect(swapped).toBe(true)
    expect(activationError).toBeInstanceOf(Error)
    expect((activationError as Error).message).toBe(
      "The hosted station transfer was refused.",
    )
    expect(world.writer.current().stations[0]?.title).toBe("Version one")
    expect(await readFile(join(active, "tend.station.ts"), "utf8")).toBe(
      source("Version one"),
    )
  })

  test("a previous-generation cleanup fsync failure preserves the promoted generation", async () => {
    const world = await openWorld()
    const first = syncInput(world.machineId, "fp-1", "Version one")
    const second = syncInput(world.machineId, "fp-2", "Version two")
    await world.controller.sync(first)
    await world.controller.activate(activationInput(first))
    await world.controller.sync(second)

    const stagingRoot = join(world.stateDirectory, "hosted-staging")
    let stagingSyncs = 0
    world.hooks.open = (async (path: string, flags?: string | number, mode?: number) => {
      const handle = await fsPromises.open(path, flags, mode)
      if (String(path) !== stagingRoot) return handle
      return {
        sync: async () => {
          stagingSyncs += 1
          if (stagingSyncs === 2) {
            throw new Error("injected previous cleanup fsync failure")
          }
          await handle.sync()
        },
        close: () => handle.close(),
      } as typeof handle
    }) as typeof fsPromises.open
    let activationError: unknown
    try {
      await world.controller.activate(activationInput(second))
    } catch (error) {
      activationError = error
    }

    expect(activationError).toBeInstanceOf(Error)
    expect((activationError as Error).message).toBe(
      "injected previous cleanup fsync failure",
    )
    expect(stagingSyncs).toBe(2)
    expect(
      await readFile(
        join(world.stationsRoot, "workers", "tend.station.ts"),
        "utf8",
      ),
    ).toBe(source("Version two"))
    expect(world.writer.current().stations[0]?.title).toBe("Version two")
  })

  test("a first activation receipt failure restores staging for an immediate retry", async () => {
    const world = await openWorld()
    const input = syncInput(world.machineId, "fp-1", "First generation")
    await world.controller.sync(input)

    const receiptFailure = new Error("injected activation manifest failure")
    const activeManifest = join(
      world.stationsRoot,
      "workers",
      ".tend-host.json",
    )
    let failedReceipt = false
    world.hooks.rename = async (from, to) => {
      if (!failedReceipt && String(to) === activeManifest) {
        failedReceipt = true
        throw receiptFailure
      }
      return rename(from, to)
    }
    await expect(
      world.controller.activate(activationInput(input)),
    ).rejects.toBe(receiptFailure)

    expect(failedReceipt).toBe(true)
    expect(await readdir(world.stationsRoot)).toEqual([])
    expect(world.writer.current().stations).toEqual([])
    await expect(
      world.controller.activate(activationInput(input)),
    ).resolves.toEqual({
      fingerprint: "fp-1",
      transferDigest: input.transferDigest,
      revision: expect.any(Number),
    })
    expect(world.writer.current().stations[0]?.title).toBe("First generation")
  })

  test("a first receipt directory-sync failure is acknowledged by an exact retry", async () => {
    const injected = failNextDirectorySync()
    const world = await openWorld(injected.sync)
    const input = syncInput(world.machineId, "fp-1", "First generation")
    await world.controller.sync(input)

    const active = join(world.stationsRoot, "workers")
    const receiptSyncFailure = new Error(
      "injected first activation receipt directory-sync failure",
    )
    injected.arm(active, receiptSyncFailure)
    try {
      await expect(
        world.controller.activate(activationInput(input)),
      ).rejects.toBe(receiptSyncFailure)
    } finally {
      injected.restore()
    }

    expect(injected.failed()).toBe(true)
    expect(world.writer.current().stations[0]?.title).toBe("First generation")
    await expect(world.controller.sync(input)).resolves.toEqual({
      fingerprint: "fp-1",
      transferDigest: input.transferDigest,
      activeFingerprint: "fp-1",
    })
    await expect(
      world.controller.activate(activationInput(input)),
    ).resolves.toEqual({
      fingerprint: "fp-1",
      transferDigest: input.transferDigest,
      revision: expect.any(Number),
    })
  })

  test("a replacement receipt directory-sync failure preserves the last good generation and remains retryable", async () => {
    const injected = failNextDirectorySync()
    const world = await openWorld(injected.sync)
    const first = syncInput(world.machineId, "fp-1", "Version one")
    const second = syncInput(world.machineId, "fp-2", "Version two")
    await world.controller.sync(first)
    await world.controller.activate(activationInput(first))
    await world.controller.sync(second)

    const active = join(world.stationsRoot, "workers")
    const receiptSyncFailure = new Error(
      "injected activation receipt directory-sync failure",
    )
    injected.arm(active, receiptSyncFailure)
    try {
      await expect(
        world.controller.activate(activationInput(second)),
      ).rejects.toBe(receiptSyncFailure)
    } finally {
      injected.restore()
    }

    expect(injected.failed()).toBe(true)
    expect(world.writer.current().stations[0]?.title).toBe("Version one")
    expect(await readFile(join(active, "tend.station.ts"), "utf8")).toBe(
      source("Version one"),
    )
    await expect(world.controller.sync(second)).resolves.toEqual({
      fingerprint: "fp-2",
      transferDigest: second.transferDigest,
      activeFingerprint: "fp-1",
    })
    await expect(
      world.controller.activate(activationInput(second)),
    ).resolves.toEqual({
      fingerprint: "fp-2",
      transferDigest: second.transferDigest,
      revision: expect.any(Number),
    })
    expect(world.writer.current().stations[0]?.title).toBe("Version two")
  }, 30_000)

  test("restart repairs a receipt-bearing replacement stranded in staging during rollback", async () => {
    const world = await openWorld()
    const first = syncInput(world.machineId, "fp-1", "Version one")
    const second = syncInput(world.machineId, "fp-2", "Version two")
    await world.controller.sync(first)
    await world.controller.activate(activationInput(first))
    await world.controller.sync(second)

    const stagingRoot = join(world.stateDirectory, "hosted-staging")
    const stagedName = (await readdir(stagingRoot)).find((name) =>
      /^[0-9a-f]{64}$/.test(name),
    )
    if (stagedName === undefined) throw new Error("expected a staged generation")
    const staged = join(stagingRoot, stagedName)
    const active = join(world.stationsRoot, "workers")
    const previous = join(
      stagingRoot,
      ".previous-00000000-0000-4000-8000-000000000012",
    )
    await rename(active, previous)
    await rename(staged, active)
    const manifestPath = join(active, ".tend-host.json")
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"))
    await writeFile(
      manifestPath,
      JSON.stringify({ ...manifest, activatedRevision: 42 }),
    )
    await rename(active, staged)

    const restarted = restart(world)
    await restarted.ready()

    expect(world.writer.current().stations[0]?.title).toBe("Version one")
    expect(
      JSON.parse(await readFile(join(staged, ".tend-host.json"), "utf8"))
        .activatedRevision,
    ).toBeUndefined()
    await expect(restarted.sync(second)).resolves.toEqual({
      fingerprint: "fp-2",
      transferDigest: second.transferDigest,
      activeFingerprint: "fp-1",
    })
    await expect(restarted.activate(activationInput(second))).resolves.toEqual({
      fingerprint: "fp-2",
      transferDigest: second.transferDigest,
      revision: expect.any(Number),
    })
    expect(world.writer.current().stations[0]?.title).toBe("Version two")
  })

  test("recovery is lazy, cached, and shared by stopped queued callers on failure", async () => {
    const world = await openWorld()
    const ownedRuntime = createDaemonRuntime()
    const failure = new Error("held recovery failed")
    const entered = Promise.withResolvers<void>()
    const released = Promise.withResolvers<void>()
    let reads = 0
    world.hooks.readdir = (async (...args: Parameters<typeof fsPromises.readdir>) => {
      if (String(args[0]) === join(world.stateDirectory, "hosted-staging")) {
        reads++
        entered.resolve()
        await released.promise
        throw failure
      }
      return fsPromises.readdir(...args)
    }) as typeof fsPromises.readdir
    try {
      const controller = startRemoteHostingController({ carry: carryHostingWithoutSteps(), randomId: testIds(0), runtime: ownedRuntime,
        stateDirectory: world.stateDirectory, stationsRoot: world.stationsRoot,
        machineId: world.machineId, hosting: world.host, writer: world.writer,
        filesystem: world.filesystem,
      })
      for (let turn = 0; turn < 20; turn++) await Promise.resolve()
      expect(reads).toBe(0)
      const ready = controller.ready()
      expect(controller.ready()).toBe(ready)
      const input = syncInput(world.machineId, "fp-1", "Failed recovery")
      const syncing = controller.sync(input)
      const activating = controller.activate(activationInput(input))
      await entered.promise
      const stopping = controller.stop()
      expect(controller.stop()).toBe(stopping)
      expect(controller.ready()).toBe(ready)
      released.resolve()
      const outcomes = await Promise.allSettled([ready, syncing, activating, stopping])
      for (const outcome of outcomes) {
        expect(outcome.status).toBe("rejected")
        if (outcome.status === "rejected") expect(outcome.reason).toBe(failure)
      }
      expect(reads).toBe(1)
      expect(await readdir(world.stationsRoot)).toEqual([])
      await expect(ownedRuntime.dispose()).rejects.toBeInstanceOf(AggregateError)
    } finally {
      released.resolve()
      world.hooks.readdir = undefined
      await ownedRuntime.dispose().catch(() => undefined)
    }
  })

  test("a failed accepted operation does not poison the next operation or stop", async () => {
    const world = await openWorld()
    const input = syncInput(world.machineId, "fp-1", "After failure")
    const invalid = world.controller.activate(activationInput(input))
    const syncing = world.controller.sync(input)
    const stopping = world.controller.stop()
    await expect(invalid).rejects.toThrow("The requested station fingerprint has not been synced.")
    await expect(syncing).resolves.toMatchObject({ fingerprint: "fp-1" })
    await stopping
    const ready = world.controller.ready()
    expect(world.controller.ready()).toBe(ready)
    await ready
  })

  test("root shutdown immediately closes hosting admission before the worker starts", async () => {
    const world = await openWorld()
    const input = syncInput(world.machineId, "fp-1", "Immediate shutdown")
    const syncing = world.controller.sync(input)
    const disposing = runtime.dispose()
    await expect(world.controller.sync(input)).rejects.toThrow("The hosted station transfer was refused.")
    await expect(syncing).resolves.toMatchObject({ fingerprint: "fp-1" })
    await disposing
    expect(world.controller.ready()).toBe(world.controller.ready())
    await world.controller.ready()
  })

  test("root shutdown joins a held staging promotion", async () => {
    const world = await openWorld()
    const input = syncInput(world.machineId, "fp-1", "Root shutdown")
    const entered = Promise.withResolvers<void>()
    const released = Promise.withResolvers<void>()
    let held = false
    world.hooks.rename = async (from, to) => {
      if (!held && basename(String(from)).startsWith(".incoming-")) {
        held = true
        entered.resolve()
        await released.promise
      }
      return rename(from, to)
    }
    try {
      const syncing = world.controller.sync(input)
      await entered.promise
      let disposed = false
      const disposing = runtime.dispose().then(() => { disposed = true })
      for (let turn = 0; turn < 20; turn++) await Promise.resolve()
      expect(disposed).toBe(false)
      await expect(world.controller.activate(activationInput(input))).rejects.toThrow("The hosted station transfer was refused.")
      released.resolve()
      await expect(syncing).resolves.toMatchObject({ fingerprint: "fp-1" })
      await disposing
    } finally {
      released.resolve()
    }
  })

  test.each(["explicit", "root"] as const)("%s stop drains already-admitted sync and activation", async (shutdown) => {
    const world = await openWorld()
    const input = syncInput(world.machineId, "fp-1", "Managed shutdown")
    const stagingRoot = join(world.stateDirectory, "hosted-staging")
    let releasePromotion!: () => void
    const promotionReleased = new Promise<void>((resolve) => {
      releasePromotion = resolve
    })
    let promotionStarted!: () => void
    const promotionHeld = new Promise<void>((resolve) => {
      promotionStarted = resolve
    })
    let stopFromPromotion: Promise<void> | undefined
    let held = false
    world.hooks.rename = async (from, to) => {
      if (
        !held &&
        dirname(String(from)) === stagingRoot &&
        basename(String(from)).startsWith(".incoming-") &&
        dirname(String(to)) === stagingRoot &&
        /^[0-9a-f]{64}$/.test(basename(String(to)))
      ) {
        held = true
        promotionStarted()
        await promotionReleased
        stopFromPromotion = world.controller.stop()
      }
      return rename(from, to)
    }
    try {
      const syncing = world.controller.sync(input)
      await promotionHeld
      const activating = world.controller.activate(activationInput(input))
      const stopping = shutdown === "root" ? runtime.dispose() : world.controller.stop()
      const controllerStopping = world.controller.stop()

      expect(world.controller.stop()).toBe(controllerStopping)
      await expect(world.controller.sync(input)).rejects.toThrow(
        "The hosted station transfer was refused.",
      )
      await expect(
        Promise.race([stopping.then(() => "stopped"), Bun.sleep(20)]),
      ).resolves.toBeUndefined()

      releasePromotion()
      await expect(syncing).resolves.toEqual({
        fingerprint: "fp-1",
        transferDigest: input.transferDigest,
        activeFingerprint: null,
      })
      if (shutdown === "explicit") {
        await expect(activating).resolves.toEqual({
          fingerprint: "fp-1",
          transferDigest: input.transferDigest,
          revision: expect.any(Number),
        })
      } else {
        await expect(activating).rejects.toThrow()
        expect(await readdir(world.stationsRoot)).toEqual([])
        expect((await readdir(stagingRoot)).filter(name => /^[0-9a-f]{64}$/.test(name))).toHaveLength(1)
      }
      await stopping
      await controllerStopping
      expect(stopFromPromotion).toBe(controllerStopping)
    } finally {
      releasePromotion()
    }
  })

  test("an updated directory stays staged until exact activation", async () => {
    const { writer, controller, machineId } = await openWorld()
    const first = syncInput(machineId, "fp-1", "Version one")
    const second = syncInput(machineId, "fp-2", "Version two")
    await controller.sync(first)
    await controller.activate(activationInput(first))
    expect(
      await controller.sync(second),
    ).toEqual({
      fingerprint: "fp-2",
      transferDigest: second.transferDigest,
      activeFingerprint: "fp-1",
    })

    expect(writer.current().stations[0]?.title).toBe("Version one")
    await expect(
      controller.activate({
        machineId,
        stationId: "workers",
        fingerprint: "wrong",
        transferDigest: second.transferDigest,
      }),
    ).rejects.toThrow(/fingerprint|synced/i)
    expect(writer.current().stations[0]?.title).toBe("Version one")

    await controller.activate(activationInput(second))
    expect(writer.current().stations[0]?.title).toBe("Version two")
  })

  test("a republished station's hosted folder is there whenever a reader looks, missing only across the one rename that swaps it", async () => {
    const world = await openWorld()
    const first = syncInput(world.machineId, "fp-1", "Version one")
    const second = syncInput(world.machineId, "fp-2", "Version two")
    await world.controller.sync(first)
    await world.controller.activate(activationInput(first))
    await world.controller.sync(second)
    const active = join(world.stationsRoot, "workers")
    const present = () => fsPromises.stat(active).then(() => true, () => false)
    const missingAt: string[] = []
    const look = async (operation: string) => { if (!(await present())) missingAt.push(operation) }
    world.hooks.readdir = (async (...args: Parameters<typeof fsPromises.readdir>) => {
      await look(`readdir ${String(args[0])}`)
      return fsPromises.readdir(...args)
    }) as typeof fsPromises.readdir
    world.hooks.open = (async (...args: Parameters<typeof fsPromises.open>) => {
      await look(`open ${String(args[0])}`)
      return fsPromises.open(...args)
    }) as typeof fsPromises.open
    world.hooks.rename = async (from, to) => {
      await look(`rename ${String(from)} -> ${String(to)}`)
      return rename(from, to)
    }

    await world.controller.activate(activationInput(second))

    expect(missingAt).toHaveLength(1)
    expect(missingAt[0]).toEndWith(`-> ${active}`)
    expect(await readFile(join(active, "tend.station.ts"), "utf8")).toBe(source("Version two"))
  })

  test("activating a newer generation needs no pending record: the hosting daemon runs what synced at once", async () => {
    const { writer, host, controller, machineId } = await openWorld()
    const first = syncInput(machineId, "fp-1", "Version one")
    const second = syncInput(machineId, "fp-2", "Version two")
    await controller.sync(first)
    await controller.activate(activationInput(first))
    await controller.sync(second)
    expect(Object.keys(writer.current().stations[0]!)).not.toContain("pendingVersion")

    await controller.activate(activationInput(second))
    expect(writer.current().stations[0]?.title).toBe("Version two")
    expect(host.readyVersion("workers")).toBeUndefined()
  })

  test("a sync without files answers only for the generation the host already holds, staged or active", async () => {
    const { stateDirectory, controller, machineId } = await openWorld()
    const first = syncInput(machineId, "fp-1", "Version one")
    const second = syncInput(machineId, "fp-2", "Version two")
    const heldQuestion = ({ files: _files, ...identity }: ReturnType<typeof syncInput>) => identity

    await expect(controller.sync(heldQuestion(first))).rejects.toThrow("The hosted station transfer is not held.")
    expect(await readdir(join(stateDirectory, "hosted-staging"))).toEqual([])

    await controller.sync(first)
    await controller.activate(activationInput(first))
    expect(await controller.sync(heldQuestion(first))).toEqual({
      fingerprint: "fp-1",
      transferDigest: first.transferDigest,
      activeFingerprint: "fp-1",
    })

    await expect(controller.sync(heldQuestion(second))).rejects.toThrow("The hosted station transfer is not held.")
    await controller.sync(second)
    expect(await controller.sync(heldQuestion(second))).toEqual({
      fingerprint: "fp-2",
      transferDigest: second.transferDigest,
      activeFingerprint: "fp-1",
    })
    await expect(
      controller.sync({ ...heldQuestion(second), transferDigest: first.transferDigest }),
    ).rejects.toThrow("The hosted station transfer is not held.")
  })

  test("a changed transfer digest cannot masquerade as the active source fingerprint", async () => {
    const { writer, controller, machineId } = await openWorld()
    const first = syncInput(machineId, "fp-same", "Version one")
    const corrected = syncInput(machineId, "fp-same", "Corrected bytes")
    await controller.sync(first)
    await controller.activate(activationInput(first))

    expect(await controller.sync(corrected)).toEqual({
      fingerprint: "fp-same",
      transferDigest: corrected.transferDigest,
      activeFingerprint: null,
    })
    await controller.activate(activationInput(corrected))

    expect(writer.current().stations[0]?.title).toBe("Corrected bytes")
  })

  test("a newer pending fingerprint replaces the one station-owned stage", async () => {
    const { stateDirectory, controller, machineId } = await openWorld()
    const first = syncInput(machineId, "fp-1", "Version one")
    const second = syncInput(machineId, "fp-2", "Version two")
    await controller.sync(first)
    await controller.sync(second)

    expect(await readdir(join(stateDirectory, "hosted-staging"))).toHaveLength(1)

    await controller.activate(activationInput(second))
    expect(await readdir(join(stateDirectory, "hosted-staging"))).toEqual([])
  })

  test("restart restores the last activated generation after promotion is interrupted", async () => {
    const world = await openWorld()
    const first = syncInput(world.machineId, "fp-1", "Version one")
    const second = syncInput(world.machineId, "fp-2", "Version two")
    await world.controller.sync(first)
    await world.controller.activate(activationInput(first))
    await world.controller.sync(second)

    const stagingRoot = join(world.stateDirectory, "hosted-staging")
    const stagedName = (await readdir(stagingRoot)).find((name) =>
      /^[0-9a-f]{64}$/.test(name),
    )!
    const active = join(world.stationsRoot, "workers")
    const previous = join(
      stagingRoot,
      ".previous-00000000-0000-4000-8000-000000000001",
    )
    await rename(active, previous)
    await rename(join(stagingRoot, stagedName), active)

    const restarted = restart(world)
    await restarted.ready()

    expect(
      JSON.parse(
        await readFile(join(world.stationsRoot, "workers", ".tend-host.json"), "utf8"),
      ).fingerprint,
    ).toBe("fp-1")
    expect(await readdir(stagingRoot)).toEqual([stagedName])
  })

  test("restart returns an interrupted first promotion to its exact staged slot", async () => {
    const world = await openWorld()
    const input = syncInput(world.machineId, "fp-1", "Version one")
    await world.controller.sync(input)

    const stagingRoot = join(world.stateDirectory, "hosted-staging")
    const stagedName = (await readdir(stagingRoot)).find((name) =>
      /^[0-9a-f]{64}$/.test(name),
    )!
    await rename(
      join(stagingRoot, stagedName),
      join(world.stationsRoot, "workers"),
    )

    const restarted = restart(world)
    await restarted.ready()

    expect(await readdir(world.stationsRoot)).toEqual([])
    expect(await readdir(stagingRoot)).toEqual([stagedName])
  })

  test("restart replaces an invalid active manifest only from a validated previous generation", async () => {
    const world = await openWorld()
    const input = syncInput(world.machineId, "fp-1", "Version one")
    await world.controller.sync(input)
    await world.controller.activate(activationInput(input))

    const stagingRoot = join(world.stateDirectory, "hosted-staging")
    const active = join(world.stationsRoot, "workers")
    const previous = join(
      stagingRoot,
      ".previous-00000000-0000-4000-8000-000000000002",
    )
    await cp(active, previous, { recursive: true })
    await writeFile(join(active, ".tend-host.json"), "{")

    const restarted = restart(world)
    await restarted.ready()

    const manifest = JSON.parse(
      await readFile(join(active, ".tend-host.json"), "utf8"),
    )
    expect(manifest.fingerprint).toBe("fp-1")
    expect(await readdir(stagingRoot)).toEqual([])
  })

  test("restart bounds validated transaction generations and ignores non-Tend names", async () => {
    const world = await openWorld()
    const input = syncInput(world.machineId, "fp-1", "Version one")
    await world.controller.sync(input)
    await world.controller.activate(activationInput(input))

    const stagingRoot = join(world.stateDirectory, "hosted-staging")
    const active = join(world.stationsRoot, "workers")
    for (const suffix of [
      "00000000-0000-4000-8000-000000000003",
      "00000000-0000-4000-8000-000000000004",
      "00000000-0000-4000-8000-000000000005",
    ]) {
      await cp(active, join(stagingRoot, ".previous-" + suffix), {
        recursive: true,
      })
    }
    const incomplete = join(
      stagingRoot,
      ".incoming-00000000-0000-4000-8000-000000000006",
    )
    await mkdir(incomplete, { mode: 0o700 })
    await writeFile(join(incomplete, "partial"), "safe partial bytes", {
      mode: 0o600,
    })
    await writeFile(
      join(
        incomplete,
        ".tend-host.json.incoming-00000000-0000-4000-8000-000000000010",
      ),
      "{",
      { mode: 0o600 },
    )
    const unrelated = join(stagingRoot, ".incoming-not-a-tend-transaction")
    await mkdir(unrelated, { mode: 0o700 })
    await writeFile(join(unrelated, "sentinel"), "untouched", { mode: 0o600 })

    const restarted = restart(world)
    await restarted.ready()

    expect(await readdir(stagingRoot)).toEqual([
      ".incoming-not-a-tend-transaction",
    ])
    expect(await readFile(join(unrelated, "sentinel"), "utf8")).toBe(
      "untouched",
    )
  })

  test("restart promotes a valid atomic manifest over a truncated durable manifest", async () => {
    const world = await openWorld()
    const input = syncInput(world.machineId, "fp-1", "Version one")
    await world.controller.sync(input)

    const stagingRoot = join(world.stateDirectory, "hosted-staging")
    const stagedName = (await readdir(stagingRoot)).find((name) =>
      /^[0-9a-f]{64}$/.test(name),
    )!
    const staged = join(stagingRoot, stagedName)
    const manifest = join(staged, ".tend-host.json")
    const incomingManifest = join(
      staged,
      ".tend-host.json.incoming-00000000-0000-4000-8000-000000000007",
    )
    await rename(manifest, incomingManifest)
    await writeFile(manifest, "{", { mode: 0o600 })

    const restarted = restart(world)
    await restarted.ready()
    await restarted.ready()

    expect(JSON.parse(await readFile(manifest, "utf8")).transferDigest).toBe(
      input.transferDigest,
    )
    expect(await readdir(staged)).not.toContain(
      ".tend-host.json.incoming-00000000-0000-4000-8000-000000000007",
    )
  })

  test("restart reads private generation files through fixed-size descriptor reads", async () => {
    const world = await openWorld()
    const input = syncInput(world.machineId, "fp-1", "Version one")
    await world.controller.sync(input)

    const stagingRoot = join(world.stateDirectory, "hosted-staging")
    const stagedName = (await readdir(stagingRoot)).find((name) =>
      /^[0-9a-f]{64}$/.test(name),
    )!
    const entryPath = join(stagingRoot, stagedName, "tend.station.ts")
    let unboundedRead = false
    world.hooks.open = (async (path: string, flags?: string | number, mode?: number) => {
      const handle = await fsPromises.open(path, flags, mode)
      if (String(path) !== entryPath) return handle
      return new Proxy(handle, {
        get(target, property, receiver) {
          if (property === "readFile") {
            return async () => {
              unboundedRead = true
              return target.readFile()
            }
          }
          const value = Reflect.get(target, property, receiver)
          return typeof value === "function" ? value.bind(target) : value
        },
      })
    }) as typeof fsPromises.open
    const restarted = restart(world)

    await restarted.ready()
    expect(unboundedRead).toBe(false)
  })

  test("restart validates an exact Tend transaction name before its filesystem type", async () => {
    expectedRecoveryFailures = 1
    const world = await openWorld()
    await world.controller.ready()
    const stagingRoot = join(world.stateDirectory, "hosted-staging")
    const collision = join(
      stagingRoot,
      ".incoming-00000000-0000-4000-8000-000000000011",
    )
    await writeFile(collision, "wrong shape", { mode: 0o600 })
    const restarted = restart(world)

    await expect(restarted.ready()).rejects.toThrow(
      "The hosted station transfer was refused.",
    )
    expect(await readFile(collision, "utf8")).toBe("wrong shape")
  })

  test("restart never removes an interrupted generation before its tree is safe", async () => {
    expectedRecoveryFailures = 2
    const world = await openWorld()
    const stagingRoot = join(world.stateDirectory, "hosted-staging")
    const incoming = join(
      stagingRoot,
      ".incoming-00000000-0000-4000-8000-000000000008",
    )
    const victim = join(world.root, "victim")
    await mkdir(stagingRoot, { mode: 0o700 })
    await mkdir(incoming, { mode: 0o700 })
    await mkdir(victim, { mode: 0o700 })
    await writeFile(join(victim, "sentinel"), "untouched", { mode: 0o600 })
    await writeFile(
      join(
        incoming,
        ".tend-host.json.incoming-00000000-0000-4000-8000-000000000009",
      ),
      "{",
      { mode: 0o600 },
    )
    await symlink(victim, join(incoming, "unsafe"))

    const restarted = restart(world)

    await expect(restarted.ready()).rejects.toThrow(
      "The hosted station transfer was refused.",
    )
    expect(await readFile(join(victim, "sentinel"), "utf8")).toBe("untouched")
    expect(await readdir(incoming)).toContain("unsafe")
  })

  test("reverting to the active fingerprint discards its obsolete pending stage", async () => {
    const { stateDirectory, controller, machineId } = await openWorld()
    const active = syncInput(machineId, "fp-1", "Version one")
    await controller.sync(active)
    await controller.activate(activationInput(active))
    await controller.sync(syncInput(machineId, "fp-2", "Version two"))

    await controller.sync(active)

    expect(await readdir(join(stateDirectory, "hosted-staging"))).toEqual([])
  })

  test("an activated tombstone retires a removed remote station", async () => {
    const { writer, host, controller, machineId } = await openWorld()
    const active = syncInput(machineId, "fp-1", "Remote workers")
    await controller.sync(active)
    await controller.activate(activationInput(active))

    const removed = {
      machineId,
      stationId: "workers",
      fingerprint: "removed-fp-1",
      transferDigest: digestEncodedStationTransferFiles([]),
      removed: true as const,
    }
    expect(
      await controller.sync(removed),
    ).toEqual({
      fingerprint: "removed-fp-1",
      transferDigest: removed.transferDigest,
      activeFingerprint: "fp-1",
    })
    expect(host.declaredFacts("workers")?.machine).toBe(machineId)

    await controller.activate({
      machineId,
      stationId: "workers",
      fingerprint: "removed-fp-1",
      transferDigest: removed.transferDigest,
    })

    expect(host.declaredFacts("workers")).toBeUndefined()
    expect(writer.current().stations).toEqual([])
  })

  test("a complete transfer preserves an empty ordinary file", async () => {
    const { stationsRoot, controller, machineId } = await openWorld()
    const input = syncInput(machineId, "fp-empty", "Empty file")
    const files = [...input.files, { path: "empty.txt", contents: "" }]
    const complete = {
      ...input,
      transferDigest: digestEncodedStationTransferFiles(files),
      files,
    }

    await controller.sync(complete)
    await controller.activate(activationInput(complete))

    expect(await readFile(join(stationsRoot, "workers", "empty.txt"))).toEqual(
      Buffer.alloc(0),
    )
  })

  test("machine mismatch and traversal are refused without changing active bytes", async () => {
    const { stationsRoot, controller, machineId } = await openWorld()
    const active = syncInput(machineId, "fp-1", "Safe")
    await controller.sync(active)
    await controller.activate(activationInput(active))
    const activePath = join(stationsRoot, "workers", "tend.station.ts")
    const before = await readFile(activePath, "utf8")

    await expect(
      controller.sync({
        ...syncInput("root@other", "fp-2", "Wrong"),
        files: [{ path: "../victim", contents: Buffer.from("bad").toString("base64") }],
      }),
    ).rejects.toThrow()
    expect(await readFile(activePath, "utf8")).toBe(before)
  })

  test("a symlink-substituted hosted root is refused without touching its victim", async () => {
    expectedRecoveryFailures = 1
    const root = await temporary.create("tend-remote-host-hostile-")
    const stateDirectory = join(root, "state")
    const victim = join(root, "victim")
    const stationsRoot = join(stateDirectory, "hosted-stations")
    await mkdir(stateDirectory, { mode: 0o700 })
    await mkdir(victim, { mode: 0o700 })
    await writeFile(join(victim, "sentinel"), "untouched")
    await symlink(victim, stationsRoot)
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory })
    const machineId = "brian@dev.internal"
    const host = startTestHosting({ runtime, stationsRoot, stateDirectory, writer, machineId })
    running.push({ root, host, writer })
    const controller = startRemoteHostingController({ carry: carryHostingWithoutSteps(), randomId: testIds(0), runtime,
      stateDirectory,
      stationsRoot,
      machineId,
      hosting: host,
      writer,
    })

    await expect(controller.sync(syncInput(machineId, "fp-1", "Bad"))).rejects.toThrow()
    expect(await readFile(join(victim, "sentinel"), "utf8")).toBe("untouched")
  })

  test("a symlink-substituted active generation is refused without touching its victim", async () => {
    const { root, stationsRoot, controller, machineId } = await openWorld()
    const input = syncInput(machineId, "fp-1", "Safe")
    await controller.sync(input)
    await controller.activate(activationInput(input))

    const active = join(stationsRoot, "workers")
    const victim = join(root, "victim")
    await cp(active, victim, { recursive: true })
    await writeFile(join(victim, "sentinel"), "untouched", { mode: 0o600 })
    await rm(active, { recursive: true })
    await symlink(victim, active)

    await expect(controller.sync(input)).rejects.toThrow(
      "The hosted station transfer was refused.",
    )
    expect(await readFile(join(victim, "sentinel"), "utf8")).toBe("untouched")
  })
})

test("publication activation returns the actual hosted generation and its retained view outcome", async () => {
  const world = await openWorld(), directory = join(world.root, "source")
  await mkdir(directory); await writeFile(join(directory, "tend.station.ts"), source("Publication"))
  const [fingerprint] = await fingerprintTestDirectories([directory], runtime)
  const input = syncInput(world.machineId, fingerprint!.whole, "Publication")
  await world.controller.sync(input)
  const receipt = await world.controller.activate({ ...activationInput(input), publicationReceipt: true } as never)
  expect(receipt).toMatchObject({ machine: world.machineId, fingerprint: fingerprint!.whole, viewStatus: "absent" })
  const revision = world.writer.current().revision
  expect(receipt.revision).toBe(revision)
  expect(await world.controller.activate({ ...activationInput(input), publicationReceipt: true } as never)).toEqual(receipt)
})

test("an activation that joins a hosting pass begun before the move runs the moved generation and proves it", async () => {
  const world = await openWorld()
  const generation = async (title: string) => {
    const directory = join(world.root, title)
    await mkdir(directory); await writeFile(join(directory, "tend.station.ts"), source(title))
    const [fingerprint] = await fingerprintTestDirectories([directory], runtime)
    return syncInput(world.machineId, fingerprint!.whole, title)
  }
  let joinsStalePass = false
  const controller = startRemoteHostingController({ carry: carryHostingWithoutSteps(), randomId: testIds(0), runtime,
    stateDirectory: world.stateDirectory,
    stationsRoot: world.stationsRoot,
    machineId: world.machineId,
    hosting: { ...world.host, tick: () => {
      if (!joinsStalePass) return world.host.tick()
      joinsStalePass = false
      return Promise.resolve()
    } },
    writer: world.writer,
    filesystem: world.filesystem,
  })
  const first = await generation("Version one"), second = await generation("Version two")
  await controller.sync(first)
  await controller.activate(activationInput(first))
  await controller.sync(second)

  joinsStalePass = true
  const receipt = await controller.activate({ ...activationInput(second), publicationReceipt: true } as never)

  expect(receipt).toMatchObject({ machine: world.machineId, fingerprint: second.fingerprint, viewStatus: "absent" })
  expect(world.writer.current().stations[0]?.title).toBe("Version two")
})

test("a hosting daemon arms no quiet window of its own: the owner's host.activate is what moves it to a new version", async () => {
  const clock = testClock({ startsAt: 0 })
  const world = await openWorld(undefined, undefined, undefined, undefined, clock)
  const generation = async (title: string) => {
    const directory = join(world.root, title)
    await mkdir(directory); await writeFile(join(directory, "tend.station.ts"), source(title))
    const [fingerprint] = await fingerprintTestDirectories([directory], runtime)
    return syncInput(world.machineId, fingerprint!.whole, title)
  }
  const first = await generation("Version one"), second = await generation("Version two")
  await world.controller.sync(first)
  await world.controller.activate(activationInput(first))
  await world.controller.sync(second)
  await world.controller.activate(activationInput(second))

  expect(world.writer.current().stations[0]?.title).toBe("Version two")
  expect(clock.pending()).toEqual([])
})

test("the owner's reading of the source rides host.sync into the active manifest, reaches a bare active tree on the next matching sync, and is refused malformed", async () => {
  const world = await openWorld(), directory = join(world.root, "source")
  await mkdir(directory); await writeFile(join(directory, "tend.station.ts"), source("Read"))
  const [fingerprint] = await fingerprintTestDirectories([directory], runtime)
  const input = syncInput(world.machineId, fingerprint!.whole, "Read")
  const bytes = Buffer.from(source("Read"))
  const shipped = { destinationName: "read", sourceDigest: "a".repeat(64),
    manifest: { version: 1 as const, files: [{ path: "tend.station.ts", byteLength: bytes.byteLength, sha256: new Bun.CryptoHasher("sha256").update(bytes).digest("hex") }] } }
  await world.controller.sync(input)
  await world.controller.activate(activationInput(input))
  expect(await world.controller.source(input.stationId)).toBeUndefined()
  await world.controller.sync({ ...input, source: shipped })
  expect(await world.controller.source(input.stationId)).toEqual(shipped)
  expect(await restart(world).source(input.stationId)).toEqual(shipped)
  expect(await world.controller.source(input.stationId, { files: true })).toEqual({ ...shipped, files: [{ path: "tend.station.ts", contents: bytes.toString("base64") }] })
  const other = await openWorld()
  await other.controller.sync({ ...syncInput(other.machineId, fingerprint!.whole, "Read"),
    source: { ...shipped, manifest: { version: 1 as const, files: [{ ...shipped.manifest.files[0]!, sha256: "c".repeat(64) }] } } })
  await other.controller.activate(activationInput(input))
  await expect(other.controller.source(input.stationId, { files: true })).rejects.toThrow("does not match the owner's reading")
  expect(await world.controller.source("nobody")).toBeUndefined()
  await expect(world.controller.source("not an id!")).rejects.toThrow()
  for (const bad of [{ ...shipped, sourceDigest: "xyz" }, { ...shipped, extra: 1 }, { ...shipped, manifest: { version: 2, files: [] } },
    { ...shipped, destinationName: "read.bak" }, { ...shipped, manifest: { version: 1, files: [{ ...shipped.manifest.files[0]!, path: "other.ts" }] } }]) {
    await expect(world.controller.sync({ ...input, source: bad as never })).rejects.toThrow("The hosted station transfer was refused.")
  }
  await expect(world.controller.sync({ machineId: input.machineId, stationId: input.stationId, fingerprint: input.fingerprint,
    transferDigest: digestEncodedStationTransferFiles([]), removed: true, source: shipped } as never)).rejects.toThrow("The hosted station transfer was refused.")
}, 30_000)

test("a station the size of a shipped one — two hundred files, the owner's reading of every one in the manifest — is hosted, read back and survives a restart", async () => {
  const world = await openWorld(), directory = join(world.root, "source")
  await mkdir(join(directory, "lib"), { recursive: true }); await writeFile(join(directory, "tend.station.ts"), source("Wide"))
  const names = Array.from({ length: 199 }, (_, index) => `lib/shared-module-with-a-long-descriptive-name-${String(index).padStart(3, "0")}.ts`)
  for (const name of names) await writeFile(join(directory, name), `export const value${name.length} = ${name.length}\n`)
  const [fingerprint] = await fingerprintTestDirectories([directory], runtime)
  const files = [{ path: "tend.station.ts", contents: Buffer.from(source("Wide")).toString("base64") },
    ...names.map((name) => ({ path: name, contents: Buffer.from(`export const value${name.length} = ${name.length}\n`).toString("base64") }))]
  const input = { machineId: world.machineId, stationId: "workers", fingerprint: fingerprint!.whole, transferDigest: digestEncodedStationTransferFiles(files), files }
  const shipped = { destinationName: "workers", sourceDigest: "b".repeat(64),
    manifest: { version: 1 as const, files: files.map((file) => { const bytes = Buffer.from(file.contents, "base64"); return { path: file.path, byteLength: bytes.byteLength, sha256: new Bun.CryptoHasher("sha256").update(bytes).digest("hex") } }) } }
  expect(JSON.stringify(shipped).length).toBeGreaterThan(8_192)
  const history = Array.from({ length: stationChangeLimits.recent + 1 }, (_, index) => ({
    at: new Date(Date.UTC(2026, 8, 18, 12, 0, 0) - index * 60_000).toISOString(), requestId: `replace-${index}`, stationId: "workers",
    from: "a".repeat(64), to: "b".repeat(64), files: { added: [], changed: names.slice(0, stationChangeLimits.listedPaths), removed: [], omitted: names.length - stationChangeLimits.listedPaths },
    author: index % 2 === 0 ? { kind: "session" as const, id: "wf-1", machine: "brian@dev.internal" } : { kind: "user" as const },
    subject: `Change ${index}`, body: "Why: the shared modules moved.\nTested: bun test lib" }))
  expect(JSON.stringify(history).length).toBeGreaterThan(1_000_000)
  await world.controller.sync({ ...input, source: shipped, history })
  await world.controller.activate(activationInput(input))
  expect(await world.controller.source(input.stationId)).toEqual(shipped)
  expect(await world.changes.history(input.stationId)).toEqual(history)
  expect(await restart(world).source(input.stationId)).toEqual(shipped)
  const shorter = history.slice(0, 3)
  await world.controller.sync({ ...input, source: shipped, history: shorter })
  expect(await world.changes.history(input.stationId)).toEqual(shorter)
  await expect(world.controller.sync({ machineId: input.machineId, stationId: input.stationId, fingerprint: input.fingerprint,
    transferDigest: digestEncodedStationTransferFiles([]), removed: true, history: shorter } as never)).rejects.toThrow("The hosted station transfer was refused.")
}, 30_000)

test("a history the host cannot write refuses the transfer before the tree lands: the same sync through a working log stages it and adopts the history", async () => {
  const world = await openWorld()
  const input = syncInput(world.machineId, "fp-history", "Remote workers")
  const history = [{ at: "2026-09-18T12:00:00.000Z", requestId: "replace-1", stationId: "workers", from: "a".repeat(64), to: "b".repeat(64),
    files: { added: [], changed: ["tend.station.ts"], removed: [], omitted: 0 }, author: { kind: "user" as const }, subject: "Change one", body: "" }]
  const failing = startRemoteHostingController({ carry: carryHostingWithoutSteps(), randomId: testIds(0), runtime, stateDirectory: world.stateDirectory, stationsRoot: world.stationsRoot, machineId: world.machineId,
    hosting: world.host, writer: world.writer, changes: { ...world.changes, receive: async () => { throw new Error("the log's disk is full") } } })
  await expect(failing.sync({ ...input, history })).rejects.toThrow("The hosted station transfer was refused.")
  expect(await world.changes.history(input.stationId)).toEqual([])
  await world.controller.sync({ ...input, history })
  expect(await world.changes.history(input.stationId)).toEqual(history)
  await world.controller.activate(activationInput(input))
  expect(world.writer.current().stations[0]?.title).toBe("Remote workers")
  const next = syncInput(world.machineId, "fp-history-two", "Remote workers again")
  await world.controller.sync({ ...next, history })
  await world.controller.activate(activationInput(next))
  expect(world.writer.current().stations[0]?.title).toBe("Remote workers again")
  expect(await world.changes.history(input.stationId)).toEqual(history)
})

test("a transfer's carried shared-ui copy lands under .tend-ui; every other dot path is still refused", async () => {
  const world = await openWorld()
  const button = Buffer.from(`export const Button = () => "carried"`).toString("base64")
  const carried = syncInput(world.machineId, "d".repeat(64), "Carried")
  carried.files.push({ path: ".tend-ui/button.tsx", contents: button })
  const withCarried = { ...carried, transferDigest: digestEncodedStationTransferFiles(carried.files) }
  await world.controller.sync(withCarried); await world.controller.activate(activationInput(withCarried))
  expect(await readFile(join(world.stationsRoot, "workers", ".tend-ui", "button.tsx"), "utf8")).toContain("carried")
  const hidden = syncInput(world.machineId, "e".repeat(64), "Hidden")
  hidden.files.push({ path: ".secret/button.tsx", contents: button })
  await expect(world.controller.sync({ ...hidden, transferDigest: digestEncodedStationTransferFiles(hidden.files) })).rejects.toThrow("The hosted station transfer was refused.")
  const nested = syncInput(world.machineId, "f".repeat(64), "Nested")
  nested.files.push({ path: "lib/.tend-ui/button.tsx", contents: button })
  await expect(world.controller.sync({ ...nested, transferDigest: digestEncodedStationTransferFiles(nested.files) })).rejects.toThrow("The hosted station transfer was refused.")
  const bare = syncInput(world.machineId, "a".repeat(63) + "b", "Bare")
  bare.files.push({ path: ".tend-ui", contents: button })
  await expect(world.controller.sync({ ...bare, transferDigest: digestEncodedStationTransferFiles(bare.files) })).rejects.toThrow("The hosted station transfer was refused.")
})

test("publication authority gate inventories active manifests, excludes unaccepted staging, and serializes activation", async () => {
  const world = await openWorld(), active = syncInput(world.machineId, "a".repeat(64), "Active"), staged = syncInput(world.machineId, "b".repeat(64), "Staged")
  await world.controller.sync(active); await world.controller.activate(activationInput(active)); await world.controller.sync(staged)
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
  const gated = world.controller.withPublicationAuthorityGate!(async references => {
    try {
      expect(world.host.publicationGeneration(active.stationId)?.fingerprint).not.toBe(active.fingerprint)
      expect(references.filter(reference => reference.stationId === active.stationId)).toEqual([{ stationId: active.stationId, generation: active.fingerprint }])
      expect(references).not.toContainEqual({ stationId: staged.stationId, generation: staged.fingerprint })
    } finally { entered.resolve() }
    await release.promise
  })
  await entered.promise
  let activated = false
  const waiting = world.controller.activate(activationInput(staged)).then(() => { activated = true })
  await Promise.resolve(); expect(activated).toBe(false)
  release.resolve(); await gated; await waiting
  expect(activated).toBe(true)
})

test("publication authority gate excludes a synthetic removal tombstone", async () => {
  const world = await openWorld(), active = syncInput(world.machineId, "a".repeat(64), "Active")
  await world.controller.sync(active); await world.controller.activate(activationInput(active))
  const removed = { machineId: world.machineId, stationId: active.stationId, fingerprint: "c".repeat(64),
    transferDigest: digestEncodedStationTransferFiles([]), removed: true as const }
  await world.controller.sync(removed); await world.controller.activate({ machineId: removed.machineId, stationId: removed.stationId,
    fingerprint: removed.fingerprint, transferDigest: removed.transferDigest })
  await world.controller.withPublicationAuthorityGate!(async references => {
    expect(references).not.toContainEqual({ stationId: removed.stationId, generation: removed.fingerprint })
  })
})

describe("carried trees", () => {
  const sha = (text: string) => new Bun.CryptoHasher("sha256").update(text).digest("hex")
  type Carried = { readonly path: string; readonly text?: string; readonly executable?: true; readonly link?: string }
  const upload = (slot: string, files: readonly Carried[], run: readonly string[] = []) => {
    const listed = files.map(file => file.link === undefined
      ? { path: file.path, sha256: sha(file.text!), executable: file.executable === true, link: null }
      : { path: file.path, sha256: sha(file.link), executable: false, link: file.link })
    return {
      slot,
      digest: carriedTreeDigest(listed, run, sha256Hex),
      run,
      files: files.map(file => file.link === undefined
        ? { path: file.path, contents: Buffer.from(file.text!).toString("base64"), executable: file.executable === true, link: null }
        : { path: file.path, contents: "", executable: false, link: file.link }),
    }
  }

  type Recorded = { readonly operation: string; readonly path: string }
  const recordingFilesystem = () => {
    const recorded: Recorded[] = []
    const hooks: { beforeMutation?: (operation: string, path: string) => Promise<void> } = {}
    const mutate = async (operation: string, path: string) => {
      recorded.push({ operation, path })
      await hooks.beforeMutation?.(operation, path)
    }
    const entered: string[] = []
    const filesystem: CarryFilesystem = {
      entry: path => { entered.push(path); return nodeCarryFilesystem.entry(path) },
      read: path => nodeCarryFilesystem.read(path),
      readLink: path => nodeCarryFilesystem.readLink(path),
      list: path => nodeCarryFilesystem.list(path),
      create: async (path, bytes, mode) => { await mutate("create", path); await nodeCarryFilesystem.create(path, bytes, mode) },
      createLink: async (target, path) => { await mutate("createLink", path); await nodeCarryFilesystem.createLink(target, path) },
      append: async (path, text) => { await mutate("append", path); await nodeCarryFilesystem.append(path, text) },
      rename: async (from, to) => { await mutate("rename", to); await nodeCarryFilesystem.rename(from, to) },
      remove: async path => { await mutate("remove", path); await nodeCarryFilesystem.remove(path) },
      removeTree: async path => { await mutate("removeTree", path); await nodeCarryFilesystem.removeTree(path) },
      makeDirectory: async path => { await mutate("makeDirectory", path); await nodeCarryFilesystem.makeDirectory(path) },
    }
    return { filesystem, recorded, hooks, entered }
  }

  const openCarried = async (options: { readonly run?: CarryRunner; readonly maximumFiles?: number } = {}) => {
    const world = await openWorld(undefined, options.maximumFiles)
    const clock = testClock({ startsAt: 0 })
    const ran: Array<{ command: string; cwd: string; environment: Readonly<Record<string, string>> }> = []
    const { filesystem, recorded, hooks, entered } = recordingFilesystem()
    const run: CarryRunner = options.run ?? (async input => { ran.push({ command: input.command, cwd: input.cwd, environment: input.environment }); return { exitCode: 0, stderr: "" } })
    const controller = startRemoteHostingController({ carry: { filesystem, run, timers: clock, clock, log: () => {}, runDeadlineMs: 60_000 },
      randomId: testIds(100), runtime, stateDirectory: world.stateDirectory, stationsRoot: world.stationsRoot,
      machineId: world.machineId, hosting: world.host, writer: world.writer, ...(options.maximumFiles === undefined ? {} : { maximumFiles: options.maximumFiles }) })
    const station = syncInput(world.machineId, "a".repeat(64), "Carrier")
    await controller.sync(station)
    await controller.activate(activationInput(station))
    const slot = join(world.stateDirectory, "carried", "workers", "setup")
    const carry = async (files: readonly Carried[], run: readonly string[] = []) => {
      const carried = upload("setup", files, run)
      await controller.syncCarry({ machineId: world.machineId, stationId: "workers", carry: carried })
      return controller.activateCarry({ machineId: world.machineId, stationId: "workers", carry: { slot: carried.slot, digest: carried.digest } })
    }
    return { world, controller, clock, ran, recorded, hooks, entered, slot, carry, read: (path: string) => readFile(join(slot, path), "utf8") }
  }

  test("the same carry activated again within a minute answers from its last walk, and walks the tree again after the minute", async () => {
    const carried = await openCarried()
    const files = [{ path: "ours.md", text: "one" }, { path: "pi/lessons.md", text: "one" }]
    const first = await carried.carry(files, ["true"])
    const walked = () => carried.entered.filter(path => path.startsWith(carried.slot)).length
    const once = walked()
    expect(once).toBeGreaterThan(0)
    await carried.clock.advance(30_000)
    expect(await carried.carry(files, ["true"])).toEqual(first)
    expect(walked()).toBe(once)
    expect(carried.ran).toHaveLength(1)
    await carried.clock.advance(30_000)
    expect(await carried.carry(files, ["true"])).toMatchObject({ conflicts: [], runFailed: null })
    expect(walked()).toBeGreaterThan(once)
    expect(carried.ran).toHaveLength(2)
  })

  test("a carry that met conflicts walks again at once, so a fix on the machine is seen", async () => {
    const carried = await openCarried()
    await carried.carry([{ path: "ours.md", text: "one" }])
    await writeFile(join(carried.slot, "ours.md"), "the machine's")
    const files = [{ path: "ours.md", text: "two" }]
    expect((await carried.carry(files)).conflicts).toHaveLength(1)
    await writeFile(join(carried.slot, "ours.md"), "one")
    expect(await carried.carry(files)).toMatchObject({ conflicts: [], written: ["ours.md"] })
  })

  test("each file is written when absent or unchanged since the last carry, left alone when equal, and left byte-identical and reported when the machine changed it", async () => {
    const carried = await openCarried()
    expect(await carried.carry([{ path: "ours.md", text: "one" }, { path: "pi/lessons.md", text: "one" }])).toMatchObject({
      written: ["ours.md", "pi/lessons.md"], deleted: [], conflicts: [], skipped: [], runFailed: null,
    })
    await writeFile(join(carried.slot, "pi", "lessons.md"), "learned on the machine")
    await writeFile(join(carried.slot, "equal.md"), "same")
    const receipt = await carried.carry([
      { path: "absent.md", text: "new" }, { path: "equal.md", text: "same" }, { path: "ours.md", text: "two" }, { path: "pi/lessons.md", text: "two" },
    ])
    expect(receipt).toEqual({
      slot: "setup", digest: expect.any(String), runFailed: null,
      written: ["absent.md", "ours.md"], deleted: [], skipped: ["equal.md"],
      conflicts: [{ path: "pi/lessons.md", carried: sha("two"), onMachine: sha("learned on the machine") }],
    })
    expect(await carried.read("pi/lessons.md")).toBe("learned on the machine")
    expect(await carried.read("ours.md")).toBe("two")
    expect(await carried.read("absent.md")).toBe("new")
  })

  test("a file the carry drops is deleted only when the machine left it unchanged, and a file in neither the carry nor the ledger survives", async () => {
    const carried = await openCarried()
    await carried.carry([{ path: "keep.md", text: "k" }, { path: "drop.md", text: "d" }, { path: "edited.md", text: "e" }])
    await writeFile(join(carried.slot, "edited.md"), "edited on the machine")
    await writeFile(join(carried.slot, "untracked.md"), "the machine's own")
    const receipt = await carried.carry([{ path: "keep.md", text: "k" }])
    expect(receipt).toMatchObject({ written: [], deleted: ["drop.md"], skipped: ["keep.md"],
      conflicts: [{ path: "edited.md", carried: null, onMachine: sha("edited on the machine") }] })
    expect((await readdir(carried.slot)).sort()).toEqual(["edited.md", "keep.md", "untracked.md"])
    expect(await carried.read("untracked.md")).toBe("the machine's own")
  })

  test("an executable file lands executable and a plain one does not", async () => {
    const carried = await openCarried()
    await carried.carry([{ path: "scripts/go.sh", text: "#!/bin/sh\n", executable: true }, { path: "notes.md", text: "n" }])
    expect((await fsPromises.stat(join(carried.slot, "scripts", "go.sh"))).mode & 0o777).toBe(0o700)
    expect((await fsPromises.stat(join(carried.slot, "notes.md"))).mode & 0o777).toBe(0o600)
  })

  test("a target the machine changes between the hash and the rename is surfaced and keeps the machine's bytes", async () => {
    const carried = await openCarried()
    await carried.carry([{ path: "lessons.md", text: "one" }])
    carried.hooks.beforeMutation = async (operation, path) => {
      if (operation === "create" && path.startsWith(carried.slot)) {
        carried.hooks.beforeMutation = undefined
        await writeFile(join(carried.slot, "lessons.md"), "raced in")
      }
    }
    expect(await carried.carry([{ path: "lessons.md", text: "two" }])).toMatchObject({
      written: [], conflicts: [{ path: "lessons.md", carried: sha("two"), onMachine: sha("raced in") }],
    })
    expect(await carried.read("lessons.md")).toBe("raced in")
    expect((await readdir(carried.slot)).sort()).toEqual(["lessons.md"])
  })

  test("an apply cut short at any write and run again reports no conflict and lands the whole carry", async () => {
    const before = [{ path: "a.md", text: "a1" }, { path: "b.md", text: "b1" }, { path: "gone.md", text: "g" }]
    const after = [{ path: "a.md", text: "a2" }, { path: "b.md", text: "b2" }, { path: "c/new.md", text: "c" }]
    for (let cut = 1; ; cut++) {
      const carried = await openCarried()
      await carried.carry(before)
      let mutations = 0
      carried.hooks.beforeMutation = async () => {
        mutations += 1
        if (mutations === cut) throw new Error("the machine lost power")
      }
      const interrupted = await carried.carry(after).then(() => false, () => true)
      carried.hooks.beforeMutation = undefined
      const receipt = await carried.carry(after)
      expect({ cut, conflicts: receipt.conflicts }).toEqual({ cut, conflicts: [] })
      expect(await carried.read("a.md")).toBe("a2")
      expect(await carried.read("b.md")).toBe("b2")
      expect(await carried.read("c/new.md")).toBe("c")
      expect((await readdir(carried.slot)).sort()).toEqual(["a.md", "b.md", "c"])
      if (!interrupted) break
    }
  }, 60_000)

  test("nothing outside the station's carried directory is written while a carry is applied", async () => {
    const carried = await openCarried()
    await carried.carry([{ path: "old.md", text: "o" }])
    carried.recorded.length = 0
    await carried.carry([{ path: "pi/agent/AGENTS.md", text: "a" }, { path: ".hidden/x", text: "x" }], ["true"])
    const station = join(carried.world.stateDirectory, "carried", "workers") + "/"
    expect(carried.recorded.length).toBeGreaterThan(0)
    expect(carried.recorded.filter(entry => !entry.path.startsWith(station))).toEqual([])
    expect(carried.recorded.filter(entry => entry.operation !== "removeTree" && !entry.path.startsWith(carried.slot + "/") &&
      !entry.path.startsWith(`${station}setup.ledger.`) && !entry.path.startsWith(`${station}.tend-carry-incoming-`) &&
      !entry.path.startsWith(`${station}.staging/`))).toEqual([])
  })

  test("run: lines execute after the apply in the slot with TEND_CARRY_SLOT, and a failing one is reported and stops the rest", async () => {
    const carried = await openCarried()
    const link = "ln -sfn \"$TEND_CARRY_SLOT/pi\" ~/.pi"
    expect(await carried.carry([{ path: "a.md", text: "a" }], [link, "true"])).toMatchObject({ runFailed: null })
    expect(carried.ran).toEqual([
      { command: link, cwd: carried.slot, environment: { TEND_CARRY_SLOT: carried.slot } },
      { command: "true", cwd: carried.slot, environment: { TEND_CARRY_SLOT: carried.slot } },
    ])
    const attempted: string[] = []
    const failing = await openCarried({ run: async ({ command }) => {
      attempted.push(command)
      return command === "bun install --frozen-lockfile" ? { exitCode: 1, stderr: "resolving\nerror: lockfile had changes, but lockfile is frozen\n" } : { exitCode: 0, stderr: "" }
    } })
    expect(await failing.carry([{ path: "a.md", text: "a" }], ["bun install --frozen-lockfile", "never"]))
      .toMatchObject({ runFailed: "bun install --frozen-lockfile (exit 1: error: lockfile had changes, but lockfile is frozen)" })
    const quiet = await openCarried({ run: async () => ({ exitCode: 2, stderr: "" }) })
    expect(await quiet.carry([{ path: "a.md", text: "a" }], ["false"])).toMatchObject({ runFailed: "false (exit 2)" })
    expect(attempted).toEqual(["bun install --frozen-lockfile"])
  })

  test("a run: line that cannot start is reported with why", async () => {
    const carried = await openCarried({ run: async () => { throw new Error("spawn /bin/sh ENOENT") } })
    expect(await carried.carry([{ path: "a.md", text: "a" }], ["bun install"])).toMatchObject({ runFailed: "bun install (spawn /bin/sh ENOENT)" })
  })

  test("a file the machine removes while the carry is deleting it is gone, not a conflict", async () => {
    const carried = await openCarried()
    await carried.carry([{ path: "keep.md", text: "k" }, { path: "drop.md", text: "d" }])
    carried.hooks.beforeMutation = async (operation, path) => {
      if (operation === "append" && path.endsWith("setup.ledger.journal")) await rm(join(carried.slot, "drop.md"), { force: true })
    }
    expect(await carried.carry([{ path: "keep.md", text: "k" }])).toMatchObject({ conflicts: [], deleted: [] })
    carried.hooks.beforeMutation = undefined
    await writeFile(join(carried.slot, "drop.md"), "made on the machine")
    expect(await carried.carry([{ path: "keep.md", text: "k2" }])).toMatchObject({ conflicts: [], written: ["keep.md"], deleted: [] })
    expect(await carried.read("drop.md")).toBe("made on the machine")
  })

  test("activating a carry takes only its slot and digest", async () => {
    const carried = await openCarried()
    const { digest } = await carried.carry([{ path: "a.md", text: "a" }])
    const activate = (carry: Record<string, unknown>) => carried.controller.activateCarry({ machineId: carried.world.machineId, stationId: "workers", carry: carry as never })
    await expect(activate({ slot: "setup", digest, files: [] })).rejects.toThrow()
    await carried.clock.advance(60_000)
    await expect(activate({ slot: "setup", digest })).resolves.toMatchObject({ skipped: ["a.md"] })
  })

  test("a run: line past its deadline is reported failed", async () => {
    const signals: AbortSignal[] = []
    const carried = await openCarried({ run: ({ signal }) => { signals.push(signal); return new Promise(() => {}) } })
    const receipt = carried.carry([{ path: "a.md", text: "a" }], ["sleep forever"])
    await carried.clock.whenPending(pending => pending.length === 1)
    await carried.clock.advance(60_000)
    expect(await receipt).toMatchObject({ runFailed: "sleep forever (no exit within 60s)", written: ["a.md"] })
    expect(signals[0]?.aborted).toBe(true)
  })

  test("a held carry is never uploaded again, and one the host lacks is asked for", async () => {
    const carried = await openCarried()
    const tree = upload("setup", [{ path: "a.md", text: "a" }])
    const ask = { machineId: carried.world.machineId, stationId: "workers", carry: { slot: "setup", digest: tree.digest } }
    await expect(carried.controller.syncCarry(ask)).rejects.toBeInstanceOf(TransferNotHeld)
    await expect(carried.controller.activateCarry(ask)).rejects.toThrow("The requested carry has not been synced.")
    expect(await carried.controller.syncCarry({ ...ask, carry: tree })).toEqual({ slot: "setup", digest: tree.digest })
    expect(await carried.controller.syncCarry(ask)).toEqual({ slot: "setup", digest: tree.digest })
    await expect(carried.controller.syncCarry({ ...ask, carry: { ...tree, digest: "f".repeat(64) } })).rejects.toThrow("The hosted station transfer was refused.")
  })

  test("the staging bound holds per generation: a station and its carry each fill it", async () => {
    const carried = await openCarried({ maximumFiles: 2 })
    expect(await carried.carry([{ path: "a.md", text: "a" }, { path: "b.md", text: "b" }])).toMatchObject({ written: ["a.md", "b.md"] })
    await expect(carried.carry([{ path: "a.md", text: "a" }, { path: "b.md", text: "b" }, { path: "c.md", text: "c" }]))
      .rejects.toThrow("The hosted station transfer was refused.")
  })

  test("a carry lands only for a station active on this machine", async () => {
    const world = await openWorld()
    const tree = upload("setup", [{ path: "a.md", text: "a" }])
    await world.controller.syncCarry({ machineId: world.machineId, stationId: "workers", carry: tree })
    await expect(world.controller.activateCarry({ machineId: world.machineId, stationId: "workers", carry: { slot: "setup", digest: tree.digest } }))
      .rejects.toThrow("A carry is applied only to a station active on this machine.")
  })

  test("a carried link lands as a symlink with the exact relative target, and an unchanged one is skipped", async () => {
    const carried = await openCarried()
    const files = [{ path: "pi/lessons.md", text: "one" }, { path: "pi/current.md", link: "lessons.md" }]
    expect(await carried.carry(files)).toMatchObject({
      written: ["pi/lessons.md", "pi/current.md"], deleted: [], skipped: [], conflicts: [], runFailed: null,
    })
    const landed = await fsPromises.lstat(join(carried.slot, "pi", "current.md"))
    expect(landed.isSymbolicLink()).toBe(true)
    expect(await fsPromises.readlink(join(carried.slot, "pi", "current.md"))).toBe("lessons.md")
    await carried.clock.advance(60_000)
    expect(await carried.carry(files)).toMatchObject({ written: [], deleted: [], skipped: ["pi/lessons.md", "pi/current.md"], conflicts: [] })
  })

  test("a machine-side file where the carry lands a link is a conflict and keeps the machine's bytes", async () => {
    const carried = await openCarried()
    await carried.carry([{ path: "pi/lessons.md", text: "one" }])
    await writeFile(join(carried.slot, "pi", "current.md"), "the machine's own")
    const receipt = await carried.carry([{ path: "pi/lessons.md", text: "one" }, { path: "pi/current.md", link: "lessons.md" }])
    expect(receipt).toMatchObject({
      written: [], deleted: [], skipped: ["pi/lessons.md"],
      conflicts: [{ path: "pi/current.md", carried: sha("lessons.md"), onMachine: sha("the machine's own") }],
    })
    expect(await carried.read("pi/current.md")).toBe("the machine's own")
  })

  test("a link whose target escapes the slot is refused at sync", async () => {
    const carried = await openCarried()
    await expect(carried.controller.syncCarry({ machineId: carried.world.machineId, stationId: "workers", carry: upload("setup", [{ path: "current.md", link: "../../x" }]) }))
      .rejects.toThrow("The hosted station transfer was refused.")
    await expect(carried.controller.syncCarry({ machineId: carried.world.machineId, stationId: "workers", carry: upload("setup", [{ path: "current.md", link: "a/../../x" }]) }))
      .rejects.toThrow("The hosted station transfer was refused.")
  })

  test("a link that climbs after a name is refused, so links chained through each other cannot leave the slot", async () => {
    const carried = await openCarried()
    await expect(carried.controller.syncCarry({ machineId: carried.world.machineId, stationId: "workers", carry: upload("setup", [{ path: "p/q/r", link: "../.." }]) }))
      .rejects.toThrow("The hosted station transfer was refused.")
    for (const link of ["r/../../x", "./x", "x/", "../../../x"]) {
      await expect(carried.controller.syncCarry({ machineId: carried.world.machineId, stationId: "workers", carry: upload("setup", [{ path: "p/q/s", link }]) }))
        .rejects.toThrow("The hosted station transfer was refused.")
    }
  })

  test("a link that climbs no higher than its own folder and then only descends is carried", async () => {
    const carried = await openCarried()
    await carried.carry([{ path: "pi/agent/skills/x/SKILL.md", text: "skill" }, { path: "claude/skills/x", link: "../../pi/agent/skills/x" }])
    expect(await fsPromises.readlink(join(carried.slot, "claude", "skills", "x"))).toBe("../../pi/agent/skills/x")
    expect(await fsPromises.readFile(join(carried.slot, "claude", "skills", "x", "SKILL.md"), "utf8")).toBe("skill")
  })

  test("a link the carry drops and the machine left alone is deleted", async () => {
    const carried = await openCarried()
    await carried.carry([{ path: "pi/lessons.md", text: "one" }, { path: "pi/current.md", link: "lessons.md" }])
    expect((await fsPromises.lstat(join(carried.slot, "pi", "current.md"))).isSymbolicLink()).toBe(true)
    expect(await carried.carry([{ path: "pi/lessons.md", text: "one" }])).toMatchObject({ written: [], deleted: ["pi/current.md"], conflicts: [] })
    expect(await fsPromises.lstat(join(carried.slot, "pi", "current.md")).catch(() => undefined)).toBeUndefined()
  })

  test("a tree without links changes nothing: regular files land and none is a link", async () => {
    const carried = await openCarried()
    expect(await carried.carry([{ path: "notes.md", text: "n" }])).toMatchObject({ written: ["notes.md"], skipped: [], conflicts: [], deleted: [] })
    const landed = await fsPromises.lstat(join(carried.slot, "notes.md"))
    expect(landed.isFile()).toBe(true)
    expect(landed.isSymbolicLink()).toBe(false)
  })
})
