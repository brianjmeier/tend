import { expect, test } from "bun:test"
import {
  chmod,
  mkdir,
  mkdtemp,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import {
  DaemonStreamCleanupError,
  type DaemonChannelClient,
} from "./daemon-channel-client"
import {
  collectContextTransferFiles,
  collectContextTransferSnapshot,
  makeDirectoryFingerprinter,
} from "./context-discovery"
import { digestEncodedContextTransferFiles } from "./context-transfer"
import type { RemoteMachineHandle, RemoteMachineGateway } from "./remote-contexts"
import {
  createRemoteContextCoordinator,
  readPackagedArtifact,
} from "./remote-contexts"
import {
  openRemoteOwnershipLedger,
  type RemoteContextOwnership,
} from "./remote-ownership"
import { createSnapshotMerger, type SnapshotSource } from "./snapshot-merge"
import type { WireSnapshot } from "./state-document"

const empty: SnapshotSource = {
  current: () => ({ revision: 0, contexts: [] }),
  subscribe: () => () => {},
}

test("packaged artifacts refuse symlinks before reading their target", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-packaged-artifact-"))
  const target = join(directory, "runtime.gz")
  const carried = join(directory, "carried-runtime.gz")
  await writeFile(target, new Uint8Array([0x1f, 0x8b]))
  await symlink(target, carried)

  try {
    await expect(readPackagedArtifact(carried, 64 * 1024 * 1024)).rejects.toThrow(
      "A packaged Tend artifact could not be read safely.",
    )
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("packaged artifact reads are exact and pre-allocation bounded", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-packaged-artifact-"))
  const artifact = join(directory, "daemon.mjs")
  const bytes = new Uint8Array([0, 1, 2, 255])
  await writeFile(artifact, bytes, { mode: 0o644 })

  try {
    await expect(readPackagedArtifact(artifact, bytes.byteLength)).resolves.toEqual(
      bytes,
    )
    await expect(
      readPackagedArtifact(artifact, bytes.byteLength - 1),
    ).rejects.toThrow("A packaged Tend artifact could not be read safely.")
    await chmod(artifact, 0o666)
    await expect(readPackagedArtifact(artifact, bytes.byteLength)).rejects.toThrow(
      "A packaged Tend artifact could not be read safely.",
    )
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

const transferredFiles = [
  { path: "tend.context.ts", contents: "Ynl0ZXM=" },
] as const
const transferredDigest = digestEncodedContextTransferFiles(transferredFiles)

const fakeWorld = (activeFingerprints: Array<string | null>) => {
  const calls: Array<{ name: string; input: Record<string, unknown> }> = []
  const client: DaemonChannelClient = {
    rpc: async (name, input) => {
      calls.push({ name, input })
      if (name === "host.sync") {
        return {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          activeFingerprint:
            input.removed === true
              ? "fp-1"
              : (activeFingerprints.shift() ?? null),
        }
      }
      if (name === "host.activate") {
        return {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          revision: 7,
        }
      }
      throw new Error(`unexpected ${name}`)
    },
    view: async () => "export default 'remote view'",
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const machine: RemoteMachineHandle = {
    id: "brian@dev.internal",
    label: "dev-brian",
    daemon: async () => client,
    wrapAttach: (command) => ({ argv: ["ssh", "--", ...command.argv] }),
  }
  const gateway: RemoteMachineGateway = {
    resolve: async () => machine,
    stop: async () => {},
  }
  const merger = createSnapshotMerger({ local: empty })
  const coordinator = createRemoteContextCoordinator({
    gateway,
    merger,
    collectFiles: async () => [...transferredFiles],
    sleep: async () => {},
  })
  return { calls, coordinator, merger }
}

test("first remote discovery syncs complete bytes and explicitly activates on the hosting daemon", async () => {
  const world = fakeWorld([null])
  await world.coordinator.syncContext({
    directoryName: "workers-home",
    directory: "/contexts/workers-home",
    contextId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake",
    fingerprint: "fp-1",
  })

  expect(world.calls).toEqual([
    {
      name: "host.sync",
      input: {
        machineId: "brian@dev.internal",
        contextId: "workers",
        fingerprint: "fp-1",
        transferDigest: transferredDigest,
        files: [{ path: "tend.context.ts", contents: "Ynl0ZXM=" }],
      },
    },
    {
      name: "host.activate",
      input: {
        machineId: "brian@dev.internal",
        contextId: "workers",
        fingerprint: "fp-1",
        transferDigest: transferredDigest,
      },
    },
  ])
  expect(world.merger.machineForContext("workers")).toBe(
    "brian@dev.internal",
  )
  await world.coordinator.stop()
})

test("confirmed unchanged ownership restores an active generation lost with the remote hosted root", async () => {
  let activeFingerprint: string | null = null
  let stagedFingerprint: string | null = null
  let durableEntries: readonly RemoteContextOwnership[] = []
  const calls: string[] = []
  const client: DaemonChannelClient = {
    rpc: async (name, input) => {
      calls.push(name)
      if (name === "host.sync") {
        if (activeFingerprint !== input.fingerprint) {
          stagedFingerprint = input.fingerprint as string
        }
        return {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          activeFingerprint,
        }
      }
      if (
        activeFingerprint !== input.fingerprint &&
        stagedFingerprint !== input.fingerprint
      ) {
        throw new Error("The requested context fingerprint has not been synced.")
      }
      activeFingerprint = input.fingerprint as string
      stagedFingerprint = null
      return {
        fingerprint: input.fingerprint,
        transferDigest: input.transferDigest,
        revision: 1,
      }
    },
    view: async () => "",
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const coordinator = createRemoteContextCoordinator({
    gateway: {
      resolve: async () => ({
        id: "brian@dev.internal",
        label: "dev-brian",
        daemon: async () => client,
        wrapAttach: (command) => command,
      }),
      stop: async () => {},
    },
    merger: createSnapshotMerger({ local: empty }),
    collectFiles: async () => [...transferredFiles],
    stateDirectory: "/unused-active-proof-ledger",
    openOwnershipLedger: async () => ({
      entries: [],
      replace: async (entries) => {
        durableEntries = entries.map((entry) => ({ ...entry }))
      },
    }),
  })
  const declaration = {
    directoryName: "workers-home",
    directory: "/contexts/workers-home",
    contextId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake",
    fingerprint: "fp-1",
  }

  await coordinator.syncContext(declaration)
  expect(durableEntries).toEqual([
    expect.objectContaining({ contextId: "workers", confirmed: true }),
  ])
  calls.length = 0

  await coordinator.syncContext(declaration)
  expect(calls).toEqual(["host.activate"])
  calls.length = 0

  /* A re-provisioned daemon has the same canonical machine and channel
     address but a new empty /tmp hosting root. */
  activeFingerprint = null
  stagedFingerprint = null
  await coordinator.syncContext(declaration)

  expect(calls).toEqual(["host.activate", "host.sync", "host.activate"])
  expect(activeFingerprint as string | null).toBe("fp-1")
  expect(coordinator.ownershipClaims()).toEqual([
    { contextId: "workers", sourceName: "workers-home" },
  ])
  expect(durableEntries).toHaveLength(1)
  await coordinator.stop()
})

test("an untransferable local graph is refused before remote ownership or machine side effects", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-remote-untransferable-"))
  const directory = join(root, "contexts", "workers-home")
  const shared = join(root, "shared.ts")
  await mkdir(directory, { recursive: true })
  await writeFile(shared, `export const title = "shared"`)
  await writeFile(
    join(directory, "tend.context.ts"),
    `import { title } from ${JSON.stringify(shared)}\nexport default title\n`,
  )
  let resolves = 0
  let daemonStarts = 0
  let remoteCalls = 0
  const client: DaemonChannelClient = {
    rpc: async () => {
      remoteCalls += 1
      return {}
    },
    view: async () => "",
    readSnapshots: async () => {},
  }
  const gateway: RemoteMachineGateway = {
    resolve: async () => {
      resolves += 1
      return {
        id: "brian@dev.internal",
        label: "dev-brian",
        daemon: async () => {
          daemonStarts += 1
          return client
        },
        wrapAttach: (command) => command,
      }
    },
    stop: async () => {},
  }
  const coordinator = createRemoteContextCoordinator({
    gateway,
    merger: createSnapshotMerger({ local: empty }),
    collectFiles: collectContextTransferFiles,
  })

  try {
    await expect(
      coordinator.syncContext({
        directoryName: "workers-home",
        directory,
        contextId: "workers",
        title: "Workers",
        host: "dev-brian",
        terminalId: "fake",
        fingerprint: "fp-1",
      }),
    ).rejects.toThrow("The context transfer layout is ambiguous.")
    expect(resolves).toBe(0)
    expect(daemonStarts).toBe(0)
    expect(remoteCalls).toBe(0)
    expect(coordinator.ownershipClaims()).toEqual([])
  } finally {
    await coordinator.stop()
    await rm(root, { recursive: true, force: true })
  }
})

test("remote sync refuses collected bytes that do not produce the authored fingerprint", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-remote-snapshot-"))
  const directory = join(root, "workers-home")
  await mkdir(directory)
  const entry = join(directory, "tend.context.ts")
  await writeFile(entry, `export default "authored"\n`)
  const authored = await makeDirectoryFingerprinter()(directory)
  await writeFile(entry, `export default "changed-during-collection"\n`)

  const calls: Array<{ name: string; input: Record<string, unknown> }> = []
  let collections = 0
  let resolutions = 0
  const client: DaemonChannelClient = {
    rpc: async (name, input) => {
      calls.push({ name, input })
      return name === "host.sync"
        ? {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            activeFingerprint: null,
          }
        : {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            revision: 1,
          }
    },
    view: async () => "",
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const gateway: RemoteMachineGateway = {
    resolve: async () => {
      resolutions += 1
      return {
        id: "brian@dev.internal",
        label: "dev-brian",
        daemon: async () => client,
        wrapAttach: (command) => command,
      }
    },
    stop: async () => {},
  }
  const coordinator = createRemoteContextCoordinator({
    gateway,
    merger: createSnapshotMerger({ local: empty }),
    collectSnapshot: async () => {
      collections += 1
      return collectContextTransferSnapshot(directory)
    },
  })
  const input = {
    directoryName: "workers-home",
    directory,
    contextId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake",
    fingerprint: authored.whole,
  }

  try {
    await expect(coordinator.syncContext(input)).rejects.toThrow(
      "The hosted context transfer was refused.",
    )
    expect(collections).toBe(2)
    expect(resolutions).toBe(0)
    expect(calls).toEqual([])
  } finally {
    await coordinator.stop()
    await rm(root, { recursive: true, force: true })
  }
})

test("an ABA retry sends the fingerprint and digest of the one accepted byte snapshot", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-remote-snapshot-aba-"))
  const directory = join(root, "workers-home")
  await mkdir(directory)
  const entry = join(directory, "tend.context.ts")
  const authoredSource = `export default "authored"\n`
  await writeFile(entry, authoredSource)
  const authored = await collectContextTransferSnapshot(directory)
  await writeFile(entry, `export default "temporary-edit"\n`)

  const calls: Array<{ name: string; input: Record<string, unknown> }> = []
  let collections = 0
  let acceptedSnapshot: Awaited<
    ReturnType<typeof collectContextTransferSnapshot>
  > | undefined
  const client: DaemonChannelClient = {
    rpc: async (name, input) => {
      calls.push({ name, input })
      return name === "host.sync"
        ? {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            activeFingerprint: null,
          }
        : {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            revision: 1,
          }
    },
    view: async () => "",
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const coordinator = createRemoteContextCoordinator({
    gateway: {
      resolve: async () => ({
        id: "brian@dev.internal",
        label: "dev-brian",
        daemon: async () => client,
        wrapAttach: (command) => command,
      }),
      stop: async () => {},
    },
    merger: createSnapshotMerger({ local: empty }),
    collectSnapshot: async () => {
      collections += 1
      const snapshot = await collectContextTransferSnapshot(directory)
      if (collections === 1) {
        await writeFile(entry, authoredSource)
      } else {
        acceptedSnapshot = snapshot
      }
      return snapshot
    },
  })

  try {
    await coordinator.syncContext({
      directoryName: "workers-home",
      directory,
      contextId: "workers",
      title: "Workers",
      host: "dev-brian",
      terminalId: "fake",
      fingerprint: authored.fingerprint.whole,
    })
    expect(collections).toBe(2)
    expect(Object.isFrozen(acceptedSnapshot)).toBe(true)
    expect(Object.isFrozen(acceptedSnapshot!.files)).toBe(true)
    expect(Object.isFrozen(acceptedSnapshot!.files[0])).toBe(true)
    expect(Object.isFrozen(acceptedSnapshot!.fingerprint)).toBe(true)
    expect(calls[0]).toEqual({
      name: "host.sync",
      input: {
        machineId: "brian@dev.internal",
        contextId: "workers",
        fingerprint: acceptedSnapshot!.fingerprint.whole,
        transferDigest: acceptedSnapshot!.transferDigest,
        files: acceptedSnapshot!.files,
      },
    })
    expect(acceptedSnapshot!.fingerprint.whole).toBe(authored.fingerprint.whole)
  } finally {
    await coordinator.stop()
    await rm(root, { recursive: true, force: true })
  }
})

test("an edited remote context stays pending until exact activation", async () => {
  const world = fakeWorld(["fp-1"])
  await world.coordinator.syncContext({
    directoryName: "workers",
    directory: "/contexts/workers",
    contextId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake",
    fingerprint: "fp-2",
  })

  expect(world.calls.map(({ name }) => name)).toEqual(["host.sync"])
  expect(world.merger.current().contexts[0]?.pendingVersion).toEqual({
    fingerprint: "fp-2",
  })

  await expect(
    world.coordinator.activate("workers", "fp-2"),
  ).resolves.toEqual({ fingerprint: "fp-2", revision: 7 })
  expect(world.calls.map(({ name }) => name)).toEqual([
    "host.sync",
    "host.activate",
  ])
  expect(world.merger.current().contexts[0]?.pendingVersion).toBeNull()
  await world.coordinator.stop()
})

test("a delegated context keeps its remote record and overlays a failed local reload", async () => {
  let publishRemote: (() => void) | undefined
  const client: DaemonChannelClient = {
    rpc: async (name, input) =>
      name === "host.sync"
        ? {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            activeFingerprint: null,
          }
        : {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            revision: 1,
          },
    view: async () => "",
    readSnapshots: async (handlers) => {
      publishRemote = () => {
        handlers.onOpen({ daemonInstanceId: "daemon", streamId: "stream" })
        void handlers.onSnapshot({
          revision: 1,
          contexts: [
            {
              id: "workers",
              title: "Workers",
              draw: { lastGood: true },
              view: null,
              pendingVersion: null,
              sessions: [],
              frame: null,
            },
          ],
        })
      }
      await new Promise<void>((resolve) =>
        handlers.signal?.addEventListener("abort", () => resolve(), {
          once: true,
        }),
      )
    },
  }
  const gateway: RemoteMachineGateway = {
    resolve: async () => ({
      id: "brian@dev.internal",
      label: "dev-brian",
      daemon: async () => client,
      wrapAttach: (command) => command,
    }),
    stop: async () => {},
  }
  const merger = createSnapshotMerger({ local: empty })
  const coordinator = createRemoteContextCoordinator({
    gateway,
    merger,
    collectFiles: async () => [...transferredFiles],
  })
  await coordinator.syncContext({
    directoryName: "workers-home",
    directory: "/contexts/workers-home",
    contextId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake",
    fingerprint: "fp-1",
  })
  for (let turn = 0; publishRemote === undefined && turn < 20; turn += 1) {
    await Bun.sleep(0)
  }
  publishRemote?.()
  await Bun.sleep(0)

  coordinator.setReloadFailure("workers", "Unexpected token")
  expect(merger.current().contexts).toEqual([
    expect.objectContaining({
      id: "workers",
      draw: { lastGood: true },
      frame: { kind: "reload-failing", detail: "Unexpected token" },
    }),
  ])

  coordinator.setReloadFailure("workers", null)
  expect(merger.current().contexts[0]?.frame).toBeNull()
  await coordinator.stop()
})

test("removing a remote declaration retires it through the existing hosting pair", async () => {
  const world = fakeWorld([null])
  await world.coordinator.syncContext({
    directoryName: "workers",
    directory: "/contexts/workers",
    contextId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake",
    fingerprint: "fp-1",
  })

  await expect(world.coordinator.removeContext("workers")).resolves.toBe(true)

  expect(world.calls.slice(-2)).toEqual([
    {
      name: "host.sync",
      input: {
        machineId: "brian@dev.internal",
        contextId: "workers",
        fingerprint: expect.stringMatching(/^[0-9a-f]{64}$/),
        transferDigest: digestEncodedContextTransferFiles([]),
        removed: true,
      },
    },
    {
      name: "host.activate",
      input: {
        machineId: "brian@dev.internal",
        contextId: "workers",
        fingerprint: expect.stringMatching(/^[0-9a-f]{64}$/),
        transferDigest: digestEncodedContextTransferFiles([]),
      },
    },
  ])
  expect(world.merger.machineForContext("workers")).toBeUndefined()
  await world.coordinator.stop()
})

test("a rejected initial ownership write publishes no remote claim and an exact retry converges", async () => {
  const persistenceFailure = new Error("initial ownership persistence failed")
  let failNextWrite = true
  let durableEntries: readonly RemoteContextOwnership[] = []
  let daemonStarts = 0
  const calls: string[] = []
  const client: DaemonChannelClient = {
    rpc: async (name, input) => {
      calls.push(name)
      return name === "host.sync"
        ? {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            activeFingerprint: null,
          }
        : {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            revision: 1,
          }
    },
    view: async () => "",
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const merger = createSnapshotMerger({ local: empty })
  const coordinator = createRemoteContextCoordinator({
    gateway: {
      resolve: async () => ({
        id: "brian@dev.internal",
        label: "dev-brian",
        daemon: async () => {
          daemonStarts += 1
          return client
        },
        wrapAttach: (command) => command,
      }),
      stop: async () => {},
    },
    merger,
    collectFiles: async () => [...transferredFiles],
    stateDirectory: "/unused-initial-claim-ledger",
    openOwnershipLedger: async () => ({
      entries: [],
      replace: async (entries) => {
        if (failNextWrite) {
          failNextWrite = false
          throw persistenceFailure
        }
        durableEntries = entries.map((entry) => ({ ...entry }))
      },
    }),
  })
  const declaration = {
    directoryName: "workers-home",
    directory: "/contexts/workers-home",
    contextId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake",
    fingerprint: "fp-1",
  }

  await expect(coordinator.syncContext(declaration)).rejects.toBe(
    persistenceFailure,
  )

  expect(durableEntries).toEqual([])
  expect(coordinator.ownershipClaims()).toEqual([])
  expect(coordinator.ownershipForSource("workers-home")).toBeUndefined()
  expect(coordinator.machineForContext("workers")).toBeUndefined()
  expect(coordinator.clientForContext("workers")).toBeUndefined()
  expect(merger.machineForContext("workers")).toBeUndefined()
  expect(merger.current().contexts).toEqual([])
  expect(daemonStarts).toBe(0)
  expect(calls).toEqual([])

  await expect(coordinator.syncContext(declaration)).resolves.toBeUndefined()
  expect(durableEntries).toEqual([
    expect.objectContaining({
      contextId: "workers",
      sourceName: "workers-home",
      fingerprint: "fp-1",
      confirmed: true,
    }),
  ])
  expect(coordinator.ownershipClaims()).toEqual([
    { contextId: "workers", sourceName: "workers-home" },
  ])
  expect(coordinator.ownershipForSource("workers-home")).toEqual({
    contextId: "workers",
  })
  expect(coordinator.machineForContext("workers")).toBe(
    "brian@dev.internal",
  )
  expect(coordinator.clientForContext("workers")).toBe(client)
  expect(merger.machineForContext("workers")).toBe(
    "brian@dev.internal",
  )
  expect(merger.current().contexts.map(({ id }) => id)).toEqual(["workers"])
  expect(calls).toEqual(["host.sync", "host.activate"])
  await coordinator.stop()
})

test("a rejected replacement ownership write preserves the exact durable generation and projection until retry", async () => {
  const persistenceFailure = new Error("replacement ownership persistence failed")
  let failNextWrite = false
  let durableEntries: readonly RemoteContextOwnership[] = []
  let activeFingerprint: string | null = null
  const calls: string[] = []
  const client: DaemonChannelClient = {
    rpc: async (name, input) => {
      calls.push(name)
      if (name === "host.sync") {
        return {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          activeFingerprint,
        }
      }
      activeFingerprint = input.fingerprint as string
      return {
        fingerprint: input.fingerprint,
        transferDigest: input.transferDigest,
        revision: 1,
      }
    },
    view: async () => "",
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const merger = createSnapshotMerger({ local: empty })
  const coordinator = createRemoteContextCoordinator({
    gateway: {
      resolve: async () => ({
        id: "brian@dev.internal",
        label: "dev-brian",
        daemon: async () => client,
        wrapAttach: (command) => command,
      }),
      stop: async () => {},
    },
    merger,
    collectFiles: async () => [...transferredFiles],
    stateDirectory: "/unused-replacement-claim-ledger",
    openOwnershipLedger: async () => ({
      entries: [],
      replace: async (entries) => {
        if (failNextWrite) {
          failNextWrite = false
          throw persistenceFailure
        }
        durableEntries = entries.map((entry) => ({ ...entry }))
      },
    }),
  })
  const initial = {
    directoryName: "workers-home",
    directory: "/contexts/workers-home",
    contextId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "terminal-v1",
    fingerprint: "fp-1",
  }
  const replacement = {
    ...initial,
    directoryName: "workers-renamed",
    directory: "/contexts/workers-renamed",
    title: "Workers renamed",
    host: "dev-brian-renamed",
    terminalId: "terminal-v2",
    fingerprint: "fp-2",
  }

  await coordinator.syncContext(initial)
  const priorDurable = durableEntries.map((entry) => ({ ...entry }))
  const priorProjection = structuredClone(merger.current())
  const callsBeforeReplacement = [...calls]
  failNextWrite = true

  await expect(coordinator.syncContext(replacement)).rejects.toBe(
    persistenceFailure,
  )

  expect(durableEntries).toEqual(priorDurable)
  expect(coordinator.ownershipClaims()).toEqual([
    { contextId: "workers", sourceName: "workers-home" },
  ])
  expect(coordinator.ownershipForSource("workers-home")).toEqual({
    contextId: "workers",
  })
  expect(coordinator.ownershipForSource("workers-renamed")).toBeUndefined()
  expect(coordinator.machineForContext("workers")).toBe(
    "brian@dev.internal",
  )
  expect(coordinator.terminalForContext("workers")).toBe("terminal-v1")
  expect(coordinator.clientForContext("workers")).toBe(client)
  expect(merger.machineForContext("workers")).toBe(
    "brian@dev.internal",
  )
  expect(merger.current()).toEqual(priorProjection)
  expect(calls).toEqual(callsBeforeReplacement)

  await expect(coordinator.syncContext(replacement)).resolves.toBeUndefined()
  expect(durableEntries).toEqual([
    {
      contextId: "workers",
      machineId: "brian@dev.internal",
      host: "dev-brian-renamed",
      sourceDirectory: "/contexts/workers-renamed",
      sourceName: "workers-renamed",
      fingerprint: "fp-2",
      title: "Workers renamed",
      terminalId: "terminal-v2",
      confirmed: false,
    },
  ])
  expect(coordinator.ownershipClaims()).toEqual([
    { contextId: "workers", sourceName: "workers-renamed" },
  ])
  expect(coordinator.ownershipForSource("workers-home")).toBeUndefined()
  expect(coordinator.ownershipForSource("workers-renamed")).toEqual({
    contextId: "workers",
  })
  expect(coordinator.terminalForContext("workers")).toBe("terminal-v2")
  expect(merger.current().contexts).toEqual([
    expect.objectContaining({
      id: "workers",
      title: "Workers renamed",
      pendingVersion: { fingerprint: "fp-2" },
    }),
  ])
  expect(calls).toEqual([...callsBeforeReplacement, "host.sync"])
  await coordinator.stop()
})

test("a failed ownership removal keeps the retired claim authoritative until an exact retry commits", async () => {
  const persistenceFailure = new Error("local ownership removal failed")
  let failRemovalPersistence = false
  let durableEntries: readonly RemoteContextOwnership[] = []
  const calls: Array<{ name: string; input: Record<string, unknown> }> = []
  const client: DaemonChannelClient = {
    rpc: async (name, input) => {
      calls.push({ name, input })
      return name === "host.sync"
        ? {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            activeFingerprint: input.removed === true ? "fp-1" : null,
          }
        : {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            revision: 1,
          }
    },
    view: async () => "",
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const merger = createSnapshotMerger({ local: empty })
  const coordinator = createRemoteContextCoordinator({
    gateway: {
      resolve: async () => ({
        id: "brian@dev.internal",
        label: "dev-brian",
        daemon: async () => client,
        wrapAttach: (command) => command,
      }),
      stop: async () => {},
    },
    merger,
    collectFiles: async () => [...transferredFiles],
    stateDirectory: "/unused-removal-ledger",
    openOwnershipLedger: async () => ({
      entries: [],
      replace: async (entries) => {
        if (failRemovalPersistence && entries.length === 0) {
          failRemovalPersistence = false
          throw persistenceFailure
        }
        durableEntries = entries.map((entry) => ({ ...entry }))
      },
    }),
  })
  const owner = {
    directoryName: "workers-home",
    directory: "/contexts/workers-home",
    contextId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake",
    fingerprint: "fp-1",
  }

  await coordinator.syncContext(owner)
  failRemovalPersistence = true
  await expect(coordinator.removeContext("workers")).rejects.toBe(
    persistenceFailure,
  )

  expect(coordinator.ownershipClaims()).toEqual([
    { contextId: "workers", sourceName: "workers-home" },
  ])
  expect(coordinator.machineForContext("workers")).toBe(
    "brian@dev.internal",
  )
  expect(durableEntries.map(({ contextId }) => contextId)).toEqual([
    "workers",
  ])
  const callsAfterRemoteRetirement = calls.length
  await expect(
    coordinator.syncContext({
      ...owner,
      directory: "/contexts/competing-workers-home",
      contextId: "reviewers",
      title: "Reviewers",
      fingerprint: "fp-reviewers",
    }),
  ).rejects.toThrow("The remote context ownership ledger is invalid.")
  expect(calls).toHaveLength(callsAfterRemoteRetirement)

  await expect(coordinator.removeContext("workers")).resolves.toBe(true)
  expect(calls).toHaveLength(callsAfterRemoteRetirement)
  expect(coordinator.ownershipClaims()).toEqual([])
  expect(durableEntries).toEqual([])
  expect(merger.machineForContext("workers")).toBeUndefined()
  await coordinator.stop()
})

test("a restart retires a remotely owned context whose source disappeared while offline", async () => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "tend-remote-ledger-"))
  const calls: Array<{ name: string; input: Record<string, unknown> }> = []
  const client: DaemonChannelClient = {
    rpc: async (name, input) => {
      calls.push({ name, input })
      if (name === "host.sync") {
        return {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          activeFingerprint: input.removed === true ? "fp-1" : null,
        }
      }
      return {
        fingerprint: input.fingerprint,
        transferDigest: input.transferDigest,
        revision: 1,
      }
    },
    view: async () => "",
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const gateway: RemoteMachineGateway = {
    resolve: async () => ({
      id: "brian@dev.internal",
      label: "dev-brian",
      daemon: async () => client,
      wrapAttach: (command) => command,
    }),
    stop: async () => {},
  }
  const open = () =>
    createRemoteContextCoordinator({
      gateway,
      merger: createSnapshotMerger({ local: empty }),
      collectFiles: async () => [...transferredFiles],
      stateDirectory,
    })

  try {
    const beforeRestart = open()
    await beforeRestart.syncContext({
      directoryName: "workers-home",
      directory: "/contexts/workers-home",
      contextId: "workers",
      title: "Workers",
      host: "dev-brian",
      terminalId: "fake",
      fingerprint: "fp-1",
    })
    await beforeRestart.stop()
    calls.length = 0

    const restarted = open()
    await restarted.ready()
    await restarted.reconcileSources([])

    expect(calls.map(({ name }) => name)).toEqual([
      "host.sync",
      "host.activate",
    ])
    expect(calls[0]?.input.removed).toBe(true)
    expect(restarted.machineForContext("workers")).toBeUndefined()
    await restarted.stop()
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("an unreachable retirement stays durable across restart and retries on recovery", async () => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "tend-remote-retry-"))
  const calls: string[] = []
  let reachable = true
  const client: DaemonChannelClient = {
    rpc: async (name, input) => {
      calls.push(name)
      return name === "host.sync"
        ? {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            activeFingerprint: input.removed === true ? "fp-1" : null,
          }
        : {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            revision: 1,
          }
    },
    view: async () => "",
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const gateway: RemoteMachineGateway = {
    resolve: async () => ({
      id: "brian@dev.internal",
      label: "dev-brian",
      daemon: async () => {
        if (!reachable) {
          throw new Error('The machine "brian@dev.internal" is unreachable.')
        }
        return client
      },
      wrapAttach: (command) => command,
    }),
    stop: async () => {},
  }
  const open = () =>
    createRemoteContextCoordinator({
      gateway,
      merger: createSnapshotMerger({ local: empty }),
      collectFiles: async () => [...transferredFiles],
      stateDirectory,
    })

  try {
    const owner = open()
    await owner.syncContext({
      directoryName: "workers-home",
      directory: "/contexts/workers-home",
      contextId: "workers",
      title: "Workers",
      host: "dev-brian",
      terminalId: "fake",
      fingerprint: "fp-1",
    })
    await owner.stop()
    calls.length = 0

    reachable = false
    const unreachable = open()
    await unreachable.ready()
    expect(unreachable.ownershipClaims()).toEqual([
      { contextId: "workers", sourceName: "workers-home" },
    ])
    await unreachable.reconcileSources([])
    expect(unreachable.ownershipClaims()).toEqual([
      { contextId: "workers", sourceName: "workers-home" },
    ])
    expect(unreachable.machineForContext("workers")).toBe(
      "brian@dev.internal",
    )
    expect(unreachable.machineIds()).toEqual(["brian@dev.internal"])
    await unreachable.stop()

    reachable = true
    const recovered = open()
    await recovered.ready()
    await recovered.reconcileSources([])
    expect(calls).toEqual(["host.sync", "host.activate"])
    expect(recovered.machineForContext("workers")).toBeUndefined()
    await recovered.stop()
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("reconciliation drains every removed source before reporting the first retirement failure", async () => {
  const removalFingerprints = new Map<string, string>()
  const retirementCalls: string[] = []
  let releaseBeta!: () => void
  const betaReleased = new Promise<void>((resolve) => {
    releaseBeta = resolve
  })
  const client: DaemonChannelClient = {
    rpc: async (name, input) => {
      const contextId = input.contextId as string
      if (name === "host.sync") {
        if (input.removed === true) {
          removalFingerprints.set(contextId, input.fingerprint as string)
        }
        return {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          activeFingerprint: input.removed === true ? "fp-1" : null,
        }
      }
      if (input.fingerprint === removalFingerprints.get(contextId)) {
        retirementCalls.push(contextId)
        if (contextId === "alpha") {
          throw new Error("alpha retirement failed")
        }
        await betaReleased
      }
      return {
        fingerprint: input.fingerprint,
        transferDigest: input.transferDigest,
        revision: 1,
      }
    },
    view: async () => "",
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const coordinator = createRemoteContextCoordinator({
    gateway: {
      resolve: async () => ({
        id: "brian@dev.internal",
        label: "dev-brian",
        daemon: async () => client,
        wrapAttach: (command) => command,
      }),
      stop: async () => {},
    },
    merger: createSnapshotMerger({ local: empty }),
    collectFiles: async () => [...transferredFiles],
  })
  const declaration = {
    directory: "/contexts/source",
    title: "Remote",
    host: "dev-brian",
    terminalId: "fake",
    fingerprint: "fp-1",
  }

  await coordinator.syncContext({
    ...declaration,
    directoryName: "alpha-source",
    directory: "/contexts/alpha-source",
    contextId: "alpha",
  })
  await coordinator.syncContext({
    ...declaration,
    directoryName: "beta-source",
    directory: "/contexts/beta-source",
    contextId: "beta",
  })

  const reconciliation = coordinator.reconcileSources([])
  await Bun.sleep(0)
  expect(retirementCalls).toEqual(["alpha", "beta"])
  expect(
    await Promise.race([
      reconciliation.then(
        () => "resolved",
        () => "rejected",
      ),
      Bun.sleep(0).then(() => "pending"),
    ]),
  ).toBe("pending")

  releaseBeta()
  await expect(reconciliation).rejects.toThrow("alpha retirement failed")
  expect(retirementCalls).toEqual(["alpha", "beta"])
  expect(coordinator.ownershipClaims()).toEqual([
    { contextId: "alpha", sourceName: "alpha-source" },
  ])
  await coordinator.stop()
})

test("same-id same-machine directory renames are ownership-only across live and offline discovery", async () => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "tend-remote-rename-"))
  const calls: string[] = []
  const client: DaemonChannelClient = {
    rpc: async (name, input) => {
      calls.push(name)
      return name === "host.sync"
        ? {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            activeFingerprint: null,
          }
        : {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            revision: 1,
          }
    },
    view: async () => "",
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const gateway: RemoteMachineGateway = {
    resolve: async () => ({
      id: "brian@dev.internal",
      label: "dev-brian",
      daemon: async () => client,
      wrapAttach: (command) => command,
    }),
    stop: async () => {},
  }
  const open = () =>
    createRemoteContextCoordinator({
      gateway,
      merger: createSnapshotMerger({ local: empty }),
      collectFiles: async () => [...transferredFiles],
      stateDirectory,
    })
  const declaration = {
    directory: "/contexts/workers-home",
    contextId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake",
    fingerprint: "fp-1",
  }

  try {
    const live = open()
    await live.syncContext({ ...declaration, directoryName: "workers-home" })
    calls.length = 0
    await live.syncContext({
      ...declaration,
      directory: "/contexts/workers-renamed",
      directoryName: "workers-renamed",
    })
    await live.reconcileSources(["workers-renamed"])
    expect(calls).toEqual([])
    await live.stop()

    const restarted = open()
    await restarted.ready()
    calls.length = 0
    await restarted.syncContext({
      ...declaration,
      directory: "/contexts/workers-again",
      directoryName: "workers-again",
    })
    await restarted.reconcileSources(["workers-again"])
    expect(calls).toEqual([])
    expect(restarted.machineForContext("workers")).toBe(
      "brian@dev.internal",
    )
    expect(restarted.clientForContext("workers")).toBe(client)
    await restarted.stop()
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("source ownership rejects a second directory before side effects and permits same-directory id migration", async () => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "tend-source-owner-"))
  const calls: string[] = []
  let resolutions = 0
  const client: DaemonChannelClient = {
    rpc: async (name, input) => {
      calls.push(name)
      return name === "host.sync"
        ? {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            activeFingerprint: null,
          }
        : {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            revision: 1,
          }
    },
    view: async () => "",
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const coordinator = createRemoteContextCoordinator({
    gateway: {
      resolve: async () => {
        resolutions += 1
        return {
          id: "brian@dev.internal",
          label: "dev-brian",
          daemon: async () => client,
          wrapAttach: (command) => command,
        }
      },
      stop: async () => {},
    },
    merger: createSnapshotMerger({ local: empty }),
    collectFiles: async () => [...transferredFiles],
    stateDirectory,
  })
  const declaration = {
    directoryName: "shared-home",
    directory: "/contexts/shared-home",
    title: "Shared",
    host: "dev-brian",
    terminalId: "fake",
    fingerprint: "fp-1",
  }

  try {
    await coordinator.syncContext({ ...declaration, contextId: "workers" })
    const settledResolutions = resolutions
    const settledCalls = [...calls]

    await expect(
      coordinator.syncContext({
        ...declaration,
        directory: "/other/shared-home",
        contextId: "reviewers",
      }),
    ).rejects.toThrow("The remote context ownership ledger is invalid.")
    expect(resolutions).toBe(settledResolutions)
    expect(calls).toEqual(settledCalls)
    expect(coordinator.machineForContext("reviewers")).toBeUndefined()
    expect(coordinator.ownershipForSource("shared-home")).toEqual({
      contextId: "workers",
    })

    await coordinator.syncContext({ ...declaration, contextId: "reviewers" })
    expect(coordinator.machineForContext("workers")).toBeUndefined()
    expect(coordinator.machineForContext("reviewers")).toBe(
      "brian@dev.internal",
    )
    expect(coordinator.ownershipForSource("shared-home")).toEqual({
      contextId: "reviewers",
    })
    await coordinator.stop()
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("a pending remote edit survives coordinator restart and remains activatable", async () => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "tend-remote-pending-"))
  const calls: string[] = []
  let activeFingerprint: string | null = null
  const client: DaemonChannelClient = {
    rpc: async (name, input) => {
      calls.push(name)
      if (name === "host.sync") {
        return {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          activeFingerprint,
        }
      }
      activeFingerprint = input.fingerprint as string
      return {
        fingerprint: input.fingerprint,
        transferDigest: input.transferDigest,
        revision: 3,
      }
    },
    view: async () => "",
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const gateway: RemoteMachineGateway = {
    resolve: async () => ({
      id: "brian@dev.internal",
      label: "dev-brian",
      daemon: async () => client,
      wrapAttach: (command) => command,
    }),
    stop: async () => {},
  }
  const open = (merger = createSnapshotMerger({ local: empty })) => ({
    merger,
    coordinator: createRemoteContextCoordinator({
      gateway,
      merger,
      collectFiles: async () => [...transferredFiles],
      stateDirectory,
    }),
  })
  const declaration = {
    directoryName: "workers",
    directory: "/contexts/workers",
    contextId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake",
  }

  try {
    const initial = open()
    await initial.coordinator.syncContext({
      ...declaration,
      fingerprint: "fp-1",
    })
    await initial.coordinator.syncContext({
      ...declaration,
      fingerprint: "fp-2",
    })
    expect(initial.merger.current().contexts[0]?.pendingVersion).toEqual({
      fingerprint: "fp-2",
    })
    await initial.coordinator.stop()

    calls.length = 0
    const restarted = open()
    await restarted.coordinator.ready()
    await restarted.coordinator.syncContext({
      ...declaration,
      fingerprint: "fp-2",
    })
    expect(calls).toEqual(["host.sync"])
    expect(restarted.merger.current().contexts[0]?.pendingVersion).toEqual({
      fingerprint: "fp-2",
    })
    await expect(
      restarted.coordinator.activate("workers", "fp-2"),
    ).resolves.toEqual({ fingerprint: "fp-2", revision: 3 })
    await restarted.coordinator.stop()
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("a lost activation response is exactly re-confirmed after restart", async () => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "tend-remote-confirm-"))
  const machineId = "brian@dev.internal"
  let activeFingerprint: string | null = null
  let loseResponse = false
  let refuseConfirmation = false
  const activationFingerprints: string[] = []
  const client: DaemonChannelClient = {
    rpc: async (name, input) => {
      if (name === "host.sync") {
        return {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          activeFingerprint,
        }
      }
      activationFingerprints.push(input.fingerprint as string)
      activeFingerprint = input.fingerprint as string
      if (loseResponse) {
        loseResponse = false
        throw new Error(`The machine "${machineId}" is unreachable.`)
      }
      return {
        fingerprint: input.fingerprint,
        transferDigest: refuseConfirmation
          ? "wrong-transfer-digest"
          : input.transferDigest,
        revision: 4,
      }
    },
    view: async () => "",
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const gateway: RemoteMachineGateway = {
    resolve: async () => ({
      id: machineId,
      label: "dev-brian",
      daemon: async () => client,
      wrapAttach: (command) => command,
    }),
    stop: async () => {},
  }
  const open = () => {
    const merger = createSnapshotMerger({ local: empty })
    return {
      merger,
      coordinator: createRemoteContextCoordinator({
        gateway,
        merger,
        collectFiles: async () => [...transferredFiles],
        stateDirectory,
      }),
    }
  }
  const declaration = {
    directoryName: "workers",
    directory: "/contexts/workers",
    contextId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake",
  }

  try {
    const initial = open()
    await initial.coordinator.syncContext({
      ...declaration,
      fingerprint: "fp-1",
    })
    await initial.coordinator.syncContext({
      ...declaration,
      fingerprint: "fp-2",
    })
    loseResponse = true
    await expect(
      initial.coordinator.activate("workers", "fp-2"),
    ).rejects.toThrow(`The machine "${machineId}" is unreachable.`)
    await initial.coordinator.stop()

    const restarted = open()
    await restarted.coordinator.ready()
    await restarted.coordinator.syncContext({
      ...declaration,
      fingerprint: "fp-2",
    })
    expect(restarted.merger.current().contexts[0]?.pendingVersion).toEqual({
      fingerprint: "fp-2",
    })
    expect(
      (await Bun.file(
        join(stateDirectory, "remote-context-ownership-v1.json"),
      ).json()).contexts[0].confirmed,
    ).toBe(false)

    refuseConfirmation = true
    await expect(
      restarted.coordinator.activate("workers", "fp-2"),
    ).rejects.toThrow("The hosted context transfer was refused.")
    expect(restarted.merger.current().contexts[0]?.pendingVersion).toEqual({
      fingerprint: "fp-2",
    })

    refuseConfirmation = false
    await expect(
      restarted.coordinator.activate("workers", "fp-2"),
    ).resolves.toEqual({ fingerprint: "fp-2", revision: 4 })
    expect(restarted.merger.current().contexts[0]?.pendingVersion).toBeNull()
    expect(
      (await Bun.file(
        join(stateDirectory, "remote-context-ownership-v1.json"),
      ).json()).contexts[0].confirmed,
    ).toBe(true)
    expect(activationFingerprints.filter((value) => value === "fp-2")).toEqual([
      "fp-2",
      "fp-2",
      "fp-2",
    ])
    await restarted.coordinator.stop()
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("retained reload retries replay the exact remote activation invocation", async () => {
  const machineId = "brian@dev.internal"
  const retained = new Map<string, Record<string, unknown>>()
  const fp2Inputs: Record<string, unknown>[] = []
  let activeFingerprint: string | null = null
  let revision = 0
  let loseFp2Response = true
  const client: DaemonChannelClient = {
    rpc: async (name, input) => {
      if (name === "host.sync") {
        return {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          activeFingerprint,
        }
      }
      const invocationId = input.invocationId
      if (input.acknowledgeAnswer === true && typeof invocationId === "string") {
        const replay = retained.get(invocationId)
        if (replay === undefined) throw new Error("missing retained answer")
        retained.delete(invocationId)
        fp2Inputs.push(input)
        return replay
      }
      if (input.fingerprint === "fp-2") fp2Inputs.push(input)
      if (typeof invocationId === "string") {
        const replay = retained.get(invocationId)
        if (replay !== undefined) return replay
      }
      activeFingerprint = input.fingerprint as string
      revision += 1
      const receipt = {
        fingerprint: input.fingerprint,
        transferDigest: input.transferDigest,
        revision,
      }
      if (typeof invocationId === "string" && input.retainAnswer === true) {
        retained.set(invocationId, receipt)
      }
      if (input.fingerprint === "fp-2" && loseFp2Response) {
        loseFp2Response = false
        throw new Error(`The machine "${machineId}" is unreachable.`)
      }
      return receipt
    },
    view: async () => "",
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const coordinator = createRemoteContextCoordinator({
    gateway: {
      resolve: async () => ({
        id: machineId,
        label: "dev-brian",
        daemon: async () => client,
        wrapAttach: (command) => command,
      }),
      stop: async () => {},
    },
    merger: createSnapshotMerger({ local: empty }),
    collectFiles: async () => [...transferredFiles],
  })
  const declaration = {
    directoryName: "workers",
    directory: "/contexts/workers",
    contextId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake",
  }

  await coordinator.syncContext({ ...declaration, fingerprint: "fp-1" })
  await coordinator.syncContext({ ...declaration, fingerprint: "fp-2" })
  await expect(
    coordinator.activate("workers", "fp-2", "reload-invocation-7"),
  ).rejects.toThrow(`The machine "${machineId}" is unreachable.`)
  await expect(
    coordinator.activate("workers", "fp-2", "reload-invocation-7"),
  ).resolves.toEqual({ fingerprint: "fp-2", revision: 2 })
  expect(fp2Inputs).toEqual([
    expect.objectContaining({
      invocationId: "reload-invocation-7",
      retainAnswer: true,
    }),
    expect.objectContaining({
      invocationId: "reload-invocation-7",
      retainAnswer: true,
    }),
    {
      invocationId: "reload-invocation-7",
      acknowledgeAnswer: true,
    },
  ])
  expect(revision).toBe(2)
  expect(retained.size).toBe(0)
  await coordinator.stop()
})

test("an obsolete activation receipt cannot confirm or clear a newer generation", async () => {
  const machineId = "brian@dev.internal"
  let remoteActive: string | null = null
  let releaseFirstActivation!: () => void
  const firstActivationReleased = new Promise<void>((resolve) => {
    releaseFirstActivation = resolve
  })
  let firstActivationStarted!: () => void
  const firstActivationCommitted = new Promise<void>((resolve) => {
    firstActivationStarted = resolve
  })
  const retained = new Map<string, Record<string, unknown>>()
  const acknowledged: string[] = []
  let durableEntries: readonly RemoteContextOwnership[] = []
  const client: DaemonChannelClient = {
    rpc: async (name, input) => {
      if (name === "host.sync") {
        return {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          activeFingerprint: remoteActive,
        }
      }
      const invocationId = input.invocationId
      if (input.acknowledgeAnswer === true && typeof invocationId === "string") {
        const receipt = retained.get(invocationId)
        if (receipt === undefined) throw new Error("missing retained answer")
        retained.delete(invocationId)
        acknowledged.push(invocationId)
        return receipt
      }
      const receipt = {
        fingerprint: input.fingerprint,
        transferDigest: input.transferDigest,
        revision: input.fingerprint === "fp-1" ? 2 : 1,
      }
      remoteActive = input.fingerprint as string
      if (typeof invocationId === "string" && input.retainAnswer === true) {
        retained.set(invocationId, receipt)
      }
      if (input.fingerprint === "fp-1") {
        firstActivationStarted()
        await firstActivationReleased
      }
      return receipt
    },
    view: async () => "",
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const gateway: RemoteMachineGateway = {
    resolve: async () => ({
      id: machineId,
      label: "dev-brian",
      daemon: async () => client,
      wrapAttach: (command) => command,
    }),
    stop: async () => {},
  }
  const open = () => {
    const merger = createSnapshotMerger({ local: empty })
    return {
      merger,
      coordinator: createRemoteContextCoordinator({
        gateway,
        merger,
        collectFiles: async () => [...transferredFiles],
        stateDirectory: "/unused-generation-ledger",
        openOwnershipLedger: async () => ({
          entries: durableEntries,
          replace: async (entries) => {
            durableEntries = entries.map((entry) => ({ ...entry }))
          },
        }),
      }),
    }
  }
  const declaration = {
    directoryName: "workers",
    directory: "/contexts/workers",
    contextId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake",
  }

  const initial = open()
  await initial.coordinator.syncContext({
    ...declaration,
    fingerprint: "fp-0",
  })
  await initial.coordinator.syncContext({
    ...declaration,
    fingerprint: "fp-1",
  })
  const obsolete = initial.coordinator.activate(
    "workers",
    "fp-1",
    "activate-fp-1",
  )
  await firstActivationCommitted
  await initial.coordinator.syncContext({
    ...declaration,
    fingerprint: "fp-2",
  })
  releaseFirstActivation()
  await expect(obsolete).resolves.toEqual({ fingerprint: "fp-1", revision: 2 })

  expect(String(remoteActive)).toBe("fp-1")
  expect(acknowledged).toEqual(["activate-fp-1"])
  expect(durableEntries[0]?.fingerprint).toBe("fp-2")
  expect(durableEntries[0]?.confirmed).toBe(false)
  expect(initial.merger.current().contexts[0]?.pendingVersion).toEqual({
    fingerprint: "fp-2",
  })
  await initial.coordinator.stop()

  const restarted = open()
  await restarted.coordinator.ready()
  await restarted.coordinator.syncContext({
    ...declaration,
    fingerprint: "fp-2",
  })
  expect(restarted.merger.current().contexts[0]?.pendingVersion).toEqual({
    fingerprint: "fp-2",
  })
  await restarted.coordinator.stop()
})

test("an acknowledged retained activation cannot be regressed by a queued ownership write", async () => {
  const machineId = "brian@dev.internal"
  const active = new Map<string, string>()
  let fp2Syncs = 0
  let releaseResync!: () => void
  const resyncReleased = new Promise<void>((resolve) => {
    releaseResync = resolve
  })
  let resyncReachedRemote!: () => void
  const resyncAtRemote = new Promise<void>((resolve) => {
    resyncReachedRemote = resolve
  })
  let acknowledged!: () => void
  const retainedAcknowledged = new Promise<void>((resolve) => {
    acknowledged = resolve
  })
  let activationReturned!: () => void
  const activationResponse = new Promise<void>((resolve) => {
    activationReturned = resolve
  })
  const retained = new Map<string, Record<string, unknown>>()
  const client: DaemonChannelClient = {
    rpc: async (name, input) => {
      const contextId = input.contextId as string
      if (name === "host.sync") {
        if (contextId === "workers" && input.fingerprint === "fp-2") {
          fp2Syncs += 1
          if (fp2Syncs === 2) {
            resyncReachedRemote()
            await resyncReleased
          }
        }
        return {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          activeFingerprint: active.get(contextId) ?? null,
        }
      }
      const invocationId = input.invocationId
      if (input.acknowledgeAnswer === true && typeof invocationId === "string") {
        const receipt = retained.get(invocationId)
        if (receipt === undefined) throw new Error("missing retained answer")
        retained.delete(invocationId)
        acknowledged()
        return receipt
      }
      const receipt = {
        fingerprint: input.fingerprint,
        transferDigest: input.transferDigest,
        revision: 1,
      }
      active.set(contextId, input.fingerprint as string)
      if (typeof invocationId === "string" && input.retainAnswer === true) {
        retained.set(invocationId, receipt)
        activationReturned()
      }
      return receipt
    },
    view: async () => "",
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  let durableEntries: readonly RemoteContextOwnership[] = []
  let holdNextWrite = false
  let releaseHeldWrite!: () => void
  let heldWriteStarted!: () => void
  const heldWriteReleased = new Promise<void>((resolve) => {
    releaseHeldWrite = resolve
  })
  const heldWrite = new Promise<void>((resolve) => {
    heldWriteStarted = resolve
  })
  let confirmationCommitted = false
  let postConfirmationDurable: boolean | undefined
  let releasePostConfirmationWrite!: () => void
  let postConfirmationWriteStarted!: () => void
  const postConfirmationWriteReleased = new Promise<void>((resolve) => {
    releasePostConfirmationWrite = resolve
  })
  const postConfirmationWrite = new Promise<void>((resolve) => {
    postConfirmationWriteStarted = resolve
  })
  const merger = createSnapshotMerger({ local: empty })
  const coordinator = createRemoteContextCoordinator({
    gateway: {
      resolve: async () => ({
        id: machineId,
        label: "dev-brian",
        daemon: async () => client,
        wrapAttach: (command) => command,
      }),
      stop: async () => {},
    },
    merger,
    collectFiles: async () => [...transferredFiles],
    stateDirectory: "/unused-serialized-ledger",
    openOwnershipLedger: async () => ({
      entries: [],
      replace: async (entries) => {
        if (holdNextWrite) {
          holdNextWrite = false
          heldWriteStarted()
          await heldWriteReleased
        } else if (
          confirmationCommitted &&
          entries.some(({ contextId }) => contextId === "reviewers")
        ) {
          postConfirmationWriteStarted()
          await postConfirmationWriteReleased
          postConfirmationDurable ??= entries.find(
            ({ contextId }) => contextId === "workers",
          )?.confirmed
        }
        durableEntries = entries.map((entry) => ({ ...entry }))
        if (
          entries.find(({ contextId }) => contextId === "workers")
            ?.confirmed === true
        ) {
          confirmationCommitted = true
        }
      },
    }),
  })
  const workers = {
    directoryName: "workers",
    directory: "/contexts/workers",
    contextId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake",
  }

  await coordinator.syncContext({ ...workers, fingerprint: "fp-1" })
  await coordinator.syncContext({ ...workers, fingerprint: "fp-2" })
  confirmationCommitted = false
  holdNextWrite = true
  const reviewersSync = coordinator.syncContext({
    ...workers,
    directoryName: "reviewers",
    directory: "/contexts/reviewers",
    contextId: "reviewers",
    title: "Reviewers",
    fingerprint: "reviewers-fp-1",
  })
  await heldWrite
  const activation = coordinator.activate(
    "workers",
    "fp-2",
    "activate-fp-2",
  )
  await activationResponse
  await Bun.sleep(0)
  const workersResync = coordinator.syncContext({
    ...workers,
    fingerprint: "fp-2",
  })
  await Bun.sleep(0)
  releaseHeldWrite()
  await postConfirmationWrite
  await retainedAcknowledged
  releasePostConfirmationWrite()
  await resyncAtRemote

  expect(postConfirmationDurable).toBe(true)
  releaseResync()
  await Promise.all([activation, reviewersSync, workersResync])
  await coordinator.stop()
})

test("retained reload persists confirmation before publication and acknowledgement", async () => {
  const machineId = "brian@dev.internal"
  const retained = new Map<string, Record<string, unknown>>()
  let durableEntries: Array<{ readonly confirmed: boolean }> = []
  let failConfirmedWrite = false
  const persistenceFailure = new Error("local ownership persistence failed")
  let activeFingerprint: string | null = null
  let revision = 0
  let fp2Executions = 0
  const client: DaemonChannelClient = {
    rpc: async (name, input) => {
      if (name === "host.sync") {
        return {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          activeFingerprint,
        }
      }
      const invocationId = input.invocationId
      if (input.acknowledgeAnswer === true && typeof invocationId === "string") {
        const replay = retained.get(invocationId)
        if (replay === undefined) throw new Error("missing retained answer")
        retained.delete(invocationId)
        return replay
      }
      if (typeof invocationId === "string") {
        const replay = retained.get(invocationId)
        if (replay !== undefined) return replay
      }
      activeFingerprint = input.fingerprint as string
      revision += 1
      if (input.fingerprint === "fp-2") fp2Executions += 1
      const receipt = {
        fingerprint: input.fingerprint,
        transferDigest: input.transferDigest,
        revision,
      }
      if (typeof invocationId === "string" && input.retainAnswer === true) {
        retained.set(invocationId, receipt)
      }
      return receipt
    },
    view: async () => "",
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const merger = createSnapshotMerger({ local: empty })
  const coordinator = createRemoteContextCoordinator({
    gateway: {
      resolve: async () => ({
        id: machineId,
        label: "dev-brian",
        daemon: async () => client,
        wrapAttach: (command) => command,
      }),
      stop: async () => {},
    },
    merger,
    collectFiles: async () => [...transferredFiles],
    stateDirectory: "/unused-test-ledger",
    openOwnershipLedger: async () => ({
      entries: [],
      replace: async (entries) => {
        if (failConfirmedWrite && entries.some((entry) => entry.confirmed)) {
          failConfirmedWrite = false
          throw persistenceFailure
        }
        durableEntries = entries.map((entry) => ({
          confirmed: entry.confirmed,
        }))
      },
    }),
  })
  const declaration = {
    directoryName: "workers",
    directory: "/contexts/workers",
    contextId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake",
  }

  await coordinator.syncContext({ ...declaration, fingerprint: "fp-1" })
  await coordinator.syncContext({ ...declaration, fingerprint: "fp-2" })
  failConfirmedWrite = true
  await expect(
    coordinator.activate("workers", "fp-2", "reload-invocation-9"),
  ).rejects.toBe(persistenceFailure)

  expect(retained.has("reload-invocation-9")).toBe(true)
  expect(durableEntries[0]?.confirmed).toBe(false)
  expect(merger.current().contexts[0]?.pendingVersion).toEqual({
    fingerprint: "fp-2",
  })
  await expect(
    coordinator.activate("workers", "fp-2", "reload-invocation-9"),
  ).resolves.toEqual({ fingerprint: "fp-2", revision: 2 })
  expect(fp2Executions).toBe(1)
  expect(retained.size).toBe(0)
  expect(durableEntries[0]?.confirmed).toBe(true)
  await coordinator.stop()
})

test("restart ownership reconnects by canonical machine when the authored alias disappeared", async () => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "tend-canonical-owner-"))
  const resolvedTargets: string[] = []
  let aliasAvailable = true
  const client: DaemonChannelClient = {
    rpc: async (name, input) =>
      name === "host.sync"
        ? {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            activeFingerprint: input.removed === true ? "fp-1" : null,
          }
        : {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            revision: 1,
          },
    view: async () => "",
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const gateway: RemoteMachineGateway = {
    resolve: async (target) => {
      resolvedTargets.push(target)
      if (target === "old-alias" && !aliasAvailable) {
        throw new Error("The SSH host could not be resolved.")
      }
      return {
        id: "brian@dev.internal",
        label: target,
        daemon: async () => client,
        wrapAttach: (command) => command,
      }
    },
    stop: async () => {},
  }
  const open = () =>
    createRemoteContextCoordinator({
      gateway,
      merger: createSnapshotMerger({ local: empty }),
      collectFiles: async () => [...transferredFiles],
      stateDirectory,
    })

  try {
    const owner = open()
    await owner.syncContext({
      directoryName: "workers-home",
      directory: "/contexts/workers-home",
      contextId: "workers",
      title: "Workers",
      host: "old-alias",
      terminalId: "fake",
      fingerprint: "fp-1",
    })
    await owner.stop()

    aliasAvailable = false
    resolvedTargets.length = 0
    const restarted = open()
    await restarted.ready()
    await restarted.reconcileSources([])
    expect(resolvedTargets).toEqual(["brian@dev.internal"])
    expect(restarted.machineForContext("workers")).toBeUndefined()
    await restarted.stop()
  } finally {
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("relocating a context retires its old machine before syncing the new one", async () => {
  const calls: Array<{ machineId: string; name: string; input: Record<string, unknown> }> = []
  const handles = new Map<string, RemoteMachineHandle>()
  for (const [host, machineId] of [
    ["dev-one", "brian@one.internal"],
    ["dev-two", "brian@two.internal"],
  ] as const) {
    const client: DaemonChannelClient = {
      rpc: async (name, input) => {
        calls.push({ machineId, name, input })
        if (name === "host.sync") {
          return {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            activeFingerprint: input.removed === true ? "fp-1" : null,
          }
        }
        return {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          revision: 7,
        }
      },
      view: async () => "",
      readSnapshots: async ({ signal }) => {
        await new Promise<void>((resolve) =>
          signal?.addEventListener("abort", () => resolve(), { once: true }),
        )
      },
    }
    handles.set(host, {
      id: machineId,
      label: host,
      daemon: async () => client,
      wrapAttach: (command) => command,
    })
  }
  const gateway: RemoteMachineGateway = {
    resolve: async (host) => handles.get(host)!,
    stop: async () => {},
  }
  const merger = createSnapshotMerger({ local: empty })
  const coordinator = createRemoteContextCoordinator({
    gateway,
    merger,
    collectFiles: async () => [
      { path: "tend.context.ts", contents: "Ynl0ZXM=" },
    ],
  })
  const input = {
    directoryName: "workers",
    directory: "/contexts/workers",
    contextId: "workers",
    title: "Workers",
    terminalId: "fake",
  }

  await coordinator.syncContext({
    ...input,
    host: "dev-one",
    fingerprint: "fp-1",
  })
  await coordinator.syncContext({
    ...input,
    host: "dev-two",
    fingerprint: "fp-2",
  })

  expect(
    calls.map(({ machineId, name, input: callInput }) => [
      machineId,
      name,
      callInput.removed === true ? "removed" : callInput.fingerprint,
    ]),
  ).toEqual([
    ["brian@one.internal", "host.sync", "fp-1"],
    ["brian@one.internal", "host.activate", "fp-1"],
    ["brian@one.internal", "host.sync", "removed"],
    ["brian@one.internal", "host.activate", expect.stringMatching(/^[0-9a-f]{64}$/)],
    ["brian@two.internal", "host.sync", "fp-2"],
    ["brian@two.internal", "host.activate", "fp-2"],
  ])
  expect(merger.machineForContext("workers")).toBe("brian@two.internal")
  await coordinator.stop()
})

test("an initially unreachable declared machine stays on the merged canvas reconnecting", async () => {
  const machineId = "brian@dev.internal"
  const gateway: RemoteMachineGateway = {
    resolve: async () => ({
      id: machineId,
      label: "dev-brian",
      daemon: async () => {
        throw new Error(`The machine "${machineId}" is unreachable.`)
      },
      wrapAttach: (command) => command,
    }),
    stop: async () => {},
  }
  const merger = createSnapshotMerger({ local: empty })
  const coordinator = createRemoteContextCoordinator({
    gateway,
    merger,
    collectFiles: async () => [...transferredFiles],
  })

  await expect(
    coordinator.syncContext({
      directoryName: "workers",
      directory: "/contexts/workers",
      contextId: "workers",
      title: "Workers",
      host: "dev-brian",
      terminalId: "fake",
      fingerprint: "fp-1",
    }),
  ).resolves.toBeUndefined()

  expect(merger.current().contexts).toEqual([
    {
      id: "workers",
      title: "Workers",
      draw: null,
      view: null,
      pendingVersion: null,
      sessions: [],
      frame: {
        kind: "reconnecting",
        detail: `The machine "${machineId}" is unreachable.`,
      },
    },
  ])
  await coordinator.stop()
})

test("a multi-cause provisioning failure is preserved instead of presented as machine-unreachable", async () => {
  const machineId = "brian@dev.internal"
  const machineUnavailable = new Error(
    `The machine "${machineId}" is unreachable.`,
  )
  const releaseFailure = new Error("the provisioning lock could not be released")
  const provisioningFailure = new AggregateError(
    [machineUnavailable, releaseFailure],
    machineUnavailable.message,
  )
  let daemonFailure: Error | undefined = provisioningFailure
  const calls: string[] = []
  const client: DaemonChannelClient = {
    rpc: async (name) => {
      calls.push(name)
      throw new Error(`unexpected ${name}`)
    },
    view: async () => "",
    readSnapshots: async () => {},
  }
  const gateway: RemoteMachineGateway = {
    resolve: async () => ({
      id: machineId,
      label: "dev-brian",
      daemon: async () => {
        const failure = daemonFailure
        daemonFailure = undefined
        if (failure !== undefined) throw failure
        return client
      },
      wrapAttach: (command) => command,
    }),
    stop: async () => {},
  }
  const coordinator = createRemoteContextCoordinator({
    gateway,
    merger: createSnapshotMerger({ local: empty }),
    collectFiles: async () => [...transferredFiles],
  })

  await expect(
    coordinator.syncContext({
      directoryName: "workers",
      directory: "/contexts/workers",
      contextId: "workers",
      title: "Workers",
      host: "dev-brian",
      terminalId: "fake",
      fingerprint: "fp-1",
    }),
  ).rejects.toBe(provisioningFailure)

  expect(coordinator.clientForContext("workers")).toBeUndefined()
  expect(calls).toEqual([])
  await coordinator.stop()
})

test("an ambiguous first activation is re-synced instead of cached as complete", async () => {
  const machineId = "brian@dev.internal"
  let syncs = 0
  let activations = 0
  const client: DaemonChannelClient = {
    rpc: async (name, input) => {
      if (name === "host.sync") {
        syncs += 1
        return {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          activeFingerprint: syncs === 1 ? null : input.fingerprint,
        }
      }
      if (name === "host.activate") {
        activations += 1
        throw new Error(`The machine "${machineId}" is unreachable.`)
      }
      throw new Error(`unexpected ${name}`)
    },
    view: async () => "",
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const gateway: RemoteMachineGateway = {
    resolve: async () => ({
      id: machineId,
      label: "dev-brian",
      daemon: async () => client,
      wrapAttach: (command) => command,
    }),
    stop: async () => {},
  }
  const merger = createSnapshotMerger({ local: empty })
  const coordinator = createRemoteContextCoordinator({
    gateway,
    merger,
    collectFiles: async () => [
      { path: "tend.context.ts", contents: "Ynl0ZXM=" },
    ],
  })
  const input = {
    directoryName: "workers",
    directory: "/contexts/workers",
    contextId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake",
    fingerprint: "fp-1",
  }

  await expect(coordinator.syncContext(input)).resolves.toBeUndefined()
  await expect(coordinator.syncContext(input)).resolves.toBeUndefined()

  expect(syncs).toBe(2)
  expect(activations).toBe(1)
  expect(coordinator.machineForContext("workers")).toBe(machineId)
  await coordinator.stop()
})

test("remote snapshots cache their immutable view before publication", async () => {
  let deliver: (() => void) | undefined
  const client: DaemonChannelClient = {
    rpc: async (_name, input) => ({
      fingerprint: input.fingerprint,
      transferDigest: input.transferDigest,
      activeFingerprint: "fp-1",
    }),
    view: async () => "export default 'remote view'",
    readSnapshots: async (handlers) => {
      deliver = () => {
        handlers.onOpen({ daemonInstanceId: "daemon", streamId: "stream" })
        void handlers.onSnapshot({
          revision: 2,
          contexts: [
            {
              id: "workers",
              title: "Workers",
              draw: null,
              view: {
                href: "/v1/views/workers/fp-view",
                fingerprint: "fp-view",
              },
              pendingVersion: null,
              sessions: [],
              frame: null,
            },
          ],
        })
      }
      await new Promise<void>((resolve) =>
        handlers.signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const gateway: RemoteMachineGateway = {
    resolve: async () => ({
      id: "brian@dev.internal",
      label: "dev-brian",
      daemon: async () => client,
      wrapAttach: (command) => command,
    }),
    stop: async () => {},
  }
  const merger = createSnapshotMerger({ local: empty })
  const coordinator = createRemoteContextCoordinator({
    gateway,
    merger,
    collectFiles: async () => [
      { path: "tend.context.ts", contents: "Ynl0ZXM=" },
    ],
  })
  await coordinator.syncContext({
    directoryName: "workers",
    directory: "/contexts/workers",
    contextId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake",
    fingerprint: "fp-1",
  })
  for (let turn = 0; deliver === undefined && turn < 20; turn += 1) {
    await Bun.sleep(0)
  }
  deliver?.()
  for (let turn = 0; merger.current().contexts[0]?.view === null && turn < 20; turn += 1) {
    await Bun.sleep(0)
  }

  expect(coordinator.views.get("workers", "fp-view")).toBe(
    "export default 'remote view'",
  )
  expect(merger.current().contexts[0]?.view?.fingerprint).toBe("fp-view")
  await coordinator.stop()
})

test("remote view custody retains only semantic references and clears on retirement and stop", async () => {
  const machineId = "brian@dev.internal"
  let activeFingerprint: string | null = null
  let publish:
    | ((snapshot: WireSnapshot) => void | Promise<void>)
    | undefined
  const viewRequests = new Map<string, number>()
  const client: DaemonChannelClient = {
    rpc: async (name, input) => {
      if (name === "host.sync") {
        return {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          activeFingerprint:
            input.fingerprint === "view-22" ? null : activeFingerprint,
        }
      }
      activeFingerprint = input.fingerprint as string
      return {
        fingerprint: input.fingerprint,
        transferDigest: input.transferDigest,
        revision: 1,
      }
    },
    view: async (_contextId, fingerprint) => {
      viewRequests.set(fingerprint, (viewRequests.get(fingerprint) ?? 0) + 1)
      return `source ${fingerprint}`
    },
    readSnapshots: async (handlers) => {
      handlers.onOpen({ daemonInstanceId: "daemon", streamId: "stream" })
      publish = handlers.onSnapshot
      await new Promise<void>((resolve) =>
        handlers.signal?.addEventListener("abort", () => resolve(), {
          once: true,
        }),
      )
    },
  }
  const merger = createSnapshotMerger({ local: empty })
  const coordinator = createRemoteContextCoordinator({
    gateway: {
      resolve: async () => ({
        id: machineId,
        label: "dev-brian",
        daemon: async () => client,
        wrapAttach: (command) => command,
      }),
      stop: async () => {},
    },
    merger,
    collectFiles: async () => [...transferredFiles],
  })
  const declaration = {
    directoryName: "workers",
    directory: "/contexts/workers",
    contextId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake",
  }
  let revision = 0
  const snapshot = (
    fingerprint: string,
    pendingFingerprint: string | null = null,
  ): WireSnapshot => ({
    revision: ++revision,
    contexts: [
      {
        id: "workers",
        title: "Workers",
        draw: null,
        view: {
          href: `/v1/views/workers/${fingerprint}`,
          fingerprint,
        },
        pendingVersion:
          pendingFingerprint === null
            ? null
            : { fingerprint: pendingFingerprint },
        sessions: [],
        frame: null,
      },
    ],
  })

  await coordinator.syncContext({ ...declaration, fingerprint: "view-0" })
  for (let turn = 0; publish === undefined && turn < 20; turn += 1) {
    await Bun.sleep(0)
  }
  for (let version = 0; version <= 5; version += 1) {
    await publish!(snapshot(`view-${version}`))
  }
  coordinator.setCollision(
    "workers",
    'The context "workers" has duplicate declarations.',
    "remote",
  )
  for (let version = 6; version <= 20; version += 1) {
    await publish!(
      snapshot(`view-${version}`, version === 20 ? "view-19" : null),
    )
  }
  await publish!(snapshot("view-5", "view-19"))
  await publish!(snapshot("view-20", "view-19"))
  coordinator.setCollision("workers", null)

  expect(viewRequests.get("view-5")).toBe(1)
  expect(coordinator.views.get("workers", "view-0")).toBe("source view-0")
  expect(coordinator.views.get("workers", "view-5")).toBeUndefined()
  expect(coordinator.views.get("workers", "view-19")).toBe("source view-19")
  expect(coordinator.views.get("workers", "view-20")).toBe("source view-20")
  expect(coordinator.views.get("workers", "view-10")).toBeUndefined()

  await publish!(snapshot("view-21"))
  expect(coordinator.views.get("workers", "view-5")).toBeUndefined()
  expect(coordinator.views.get("workers", "view-19")).toBeUndefined()
  expect(coordinator.views.get("workers", "view-20")).toBeUndefined()
  expect(coordinator.views.get("workers", "view-0")).toBe("source view-0")
  expect(coordinator.views.get("workers", "view-21")).toBe("source view-21")

  await coordinator.removeContext("workers")
  await coordinator.syncContext({ ...declaration, fingerprint: "view-22" })
  expect(coordinator.views.get("workers", "view-21")).toBeUndefined()
  await publish!(snapshot("view-22"))
  expect(coordinator.views.get("workers", "view-22")).toBe("source view-22")

  await coordinator.stop()
  expect(coordinator.views.get("workers", "view-22")).toBeUndefined()
})

test("remote view custody includes machine identity across relocation", async () => {
  const deliveries = new Map<string, () => void>()
  const handles = new Map<string, RemoteMachineHandle>()
  for (const [host, machineId] of [
    ["dev-one", "brian@one.internal"],
    ["dev-two", "brian@two.internal"],
  ] as const) {
    const client: DaemonChannelClient = {
      rpc: async (name, input) =>
        name === "host.sync"
          ? {
              fingerprint: input.fingerprint,
              transferDigest: input.transferDigest,
              activeFingerprint: input.fingerprint,
            }
          : {
              fingerprint: input.fingerprint,
              transferDigest: input.transferDigest,
              revision: 1,
            },
      view: async () => `export default ${JSON.stringify(machineId)}`,
      readSnapshots: async (handlers) => {
        deliveries.set(machineId, () => {
          handlers.onOpen({
            daemonInstanceId: `daemon-${machineId}`,
            streamId: `stream-${machineId}`,
          })
          void handlers.onSnapshot({
            revision: 1,
            contexts: [
              {
                id: "workers",
                title: "Workers",
                draw: null,
                view: {
                  href: "/v1/views/workers/shared-view",
                  fingerprint: "shared-view",
                },
                pendingVersion: null,
                sessions: [],
                frame: null,
              },
            ],
          })
        })
        await new Promise<void>((resolve) =>
          handlers.signal?.addEventListener("abort", () => resolve(), {
            once: true,
          }),
        )
      },
    }
    handles.set(host, {
      id: machineId,
      label: host,
      daemon: async () => client,
      wrapAttach: (command) => command,
    })
  }
  const coordinator = createRemoteContextCoordinator({
    gateway: {
      resolve: async (host) => handles.get(host)!,
      stop: async () => {},
    },
    merger: createSnapshotMerger({ local: empty }),
    collectFiles: async () => [...transferredFiles],
  })
  const declaration = {
    directoryName: "workers",
    directory: "/contexts/workers",
    contextId: "workers",
    title: "Workers",
    terminalId: "fake",
  }

  await coordinator.syncContext({
    ...declaration,
    host: "dev-one",
    fingerprint: "fp-one",
  })
  for (let turn = 0; !deliveries.has("brian@one.internal") && turn < 20; turn += 1) {
    await Bun.sleep(0)
  }
  deliveries.get("brian@one.internal")?.()
  await Bun.sleep(0)
  expect(coordinator.views.get("workers", "shared-view")).toContain(
    "brian@one.internal",
  )

  await coordinator.syncContext({
    ...declaration,
    host: "dev-two",
    fingerprint: "fp-two",
  })
  expect(coordinator.views.get("workers", "shared-view")).toBeUndefined()
  await coordinator.stop()
})

test("coordinator stop aborts a view fetch before draining its machine stream", async () => {
  let viewStarted!: () => void
  const started = new Promise<void>((resolve) => {
    viewStarted = resolve
  })
  let viewSignal: AbortSignal | undefined
  let gatewayStopped = false
  const client: DaemonChannelClient = {
    rpc: async (_name, input) => ({
      fingerprint: input.fingerprint,
      transferDigest: input.transferDigest,
      activeFingerprint: input.fingerprint,
    }),
    view: async (_contextId, _fingerprint, options) => {
      viewSignal = options?.signal
      viewStarted()
      await new Promise<void>((_resolve, reject) => {
        options?.signal?.addEventListener(
          "abort",
          () =>
            reject(
              new Error(
                'The machine "brian@dev.internal" is unreachable.',
              ),
            ),
          { once: true },
        )
      })
      throw new Error("the aborted view must not resolve")
    },
    readSnapshots: async (handlers) => {
      handlers.onOpen({ daemonInstanceId: "daemon", streamId: "stream" })
      await handlers.onSnapshot({
        revision: 1,
        contexts: [
          {
            id: "workers",
            title: "Workers",
            draw: null,
            view: {
              href: "/v1/views/workers/fp-view",
              fingerprint: "fp-view",
            },
            pendingVersion: null,
            sessions: [],
            frame: null,
          },
        ],
      })
    },
  }
  const gateway: RemoteMachineGateway = {
    resolve: async () => ({
      id: "brian@dev.internal",
      label: "dev-brian",
      daemon: async () => client,
      wrapAttach: (command) => command,
    }),
    stop: async () => {
      gatewayStopped = true
    },
  }
  const coordinator = createRemoteContextCoordinator({
    gateway,
    merger: createSnapshotMerger({ local: empty }),
    collectFiles: async () => [...transferredFiles],
  })

  await coordinator.syncContext({
    directoryName: "workers",
    directory: "/contexts/workers",
    contextId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake",
    fingerprint: "fp-1",
  })
  await started

  const result = await Promise.race([
    coordinator.stop().then(() => "stopped" as const),
    Bun.sleep(100).then(() => "hung" as const),
  ])

  expect(result).toBe("stopped")
  expect(viewSignal?.aborted).toBe(true)
  expect(gatewayStopped).toBe(true)
})

test("coordinator stop reports an accepted stream that could not be released", async () => {
  const cleanupFailure = new DaemonStreamCleanupError(
    'The machine "brian@dev.internal" is unreachable.',
  )
  let streamStarted!: () => void
  const started = new Promise<void>((resolve) => {
    streamStarted = resolve
  })
  let gatewayStopped = false
  const client: DaemonChannelClient = {
    rpc: async (_name, input) => ({
      fingerprint: input.fingerprint,
      transferDigest: input.transferDigest,
      activeFingerprint: input.fingerprint,
    }),
    view: async () => "",
    readSnapshots: async ({ signal }) => {
      streamStarted()
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
      throw cleanupFailure
    },
  }
  const coordinator = createRemoteContextCoordinator({
    gateway: {
      resolve: async () => ({
        id: "brian@dev.internal",
        label: "dev-brian",
        daemon: async () => client,
        wrapAttach: (command) => command,
      }),
      stop: async () => {
        gatewayStopped = true
      },
    },
    merger: createSnapshotMerger({ local: empty }),
    collectFiles: async () => [...transferredFiles],
  })

  await coordinator.syncContext({
    directoryName: "workers",
    directory: "/contexts/workers",
    contextId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake",
    fingerprint: "fp-1",
  })
  await started

  await expect(coordinator.stop()).rejects.toBe(cleanupFailure)
  expect(gatewayStopped).toBe(true)
})

test("concurrent coordinator stops share the complete gateway drain", async () => {
  let gatewayStopStarted!: () => void
  const gatewayStarted = new Promise<void>((resolve) => {
    gatewayStopStarted = resolve
  })
  let releaseGateway!: () => void
  const gatewayReleased = new Promise<void>((resolve) => {
    releaseGateway = resolve
  })
  const coordinator = createRemoteContextCoordinator({
    gateway: {
      resolve: async () => {
        throw new Error("no machine should be resolved")
      },
      stop: async () => {
        gatewayStopStarted()
        await gatewayReleased
      },
    },
    merger: createSnapshotMerger({ local: empty }),
    collectFiles: async () => [...transferredFiles],
  })

  const first = coordinator.stop()
  await gatewayStarted
  const second = coordinator.stop()
  expect(
    await Promise.race([
      second.then(() => "stopped" as const),
      Bun.sleep(20).then(() => "draining" as const),
    ]),
  ).toBe("draining")
  releaseGateway()
  await expect(Promise.all([first, second])).resolves.toEqual([
    undefined,
    undefined,
  ])
})

test("coordinator shutdown joins an admitted durable-ownership restore", async () => {
  const stateDirectory = await mkdtemp(join(tmpdir(), "tend-owner-stop-"))
  const ledger = await openRemoteOwnershipLedger({ stateDirectory })
  await ledger.replace([
    {
      contextId: "workers",
      machineId: "brian@dev.internal",
      host: "dev-brian",
      sourceDirectory: "/contexts/workers",
      sourceName: "workers",
      fingerprint: "fp-1",
      title: "Workers",
      terminalId: "fake",
      confirmed: true,
    },
  ])
  let resolveStarted!: () => void
  const enteredResolve = new Promise<void>((resolve) => {
    resolveStarted = resolve
  })
  let releaseResolve!: () => void
  const resolveReleased = new Promise<void>((resolve) => {
    releaseResolve = resolve
  })
  let gatewayStopped = false
  const merger = createSnapshotMerger({ local: empty })
  const coordinator = createRemoteContextCoordinator({
    gateway: {
      resolve: async () => {
        resolveStarted()
        await resolveReleased
        return {
          id: "brian@dev.internal",
          label: "dev-brian",
          daemon: async () => {
            throw new Error("the daemon must not start during shutdown")
          },
          wrapAttach: (command) => command,
        }
      },
      stop: async () => {
        gatewayStopped = true
      },
    },
    merger,
    collectFiles: async () => [...transferredFiles],
    stateDirectory,
  })

  try {
    await enteredResolve
    let stopSettled = false
    const stopping = coordinator.stop().finally(() => {
      stopSettled = true
    })
    await Bun.sleep(0)
    expect(stopSettled).toBe(false)
    expect(gatewayStopped).toBe(true)

    releaseResolve()
    await stopping
    expect(coordinator.ownershipClaims()).toEqual([])
  } finally {
    releaseResolve()
    await coordinator.stop().catch(() => undefined)
    merger.stop()
    await rm(stateDirectory, { recursive: true, force: true })
  }
})

test("coordinator stop drains an admitted sync before any post-stop RPC or ownership mutation", async () => {
  let collectionStarted!: () => void
  const enteredCollection = new Promise<void>((resolve) => {
    collectionStarted = resolve
  })
  let releaseCollection!: () => void
  const collectionReleased = new Promise<void>((resolve) => {
    releaseCollection = resolve
  })
  const rpcCalls: string[] = []
  const client: DaemonChannelClient = {
    rpc: async (name, input) => {
      rpcCalls.push(name)
      return name === "host.sync"
        ? {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            activeFingerprint: null,
          }
        : {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            revision: 1,
          }
    },
    view: async () => "",
    readSnapshots: async () => {},
  }
  const coordinator = createRemoteContextCoordinator({
    gateway: {
      resolve: async () => ({
        id: "brian@dev.internal",
        label: "dev-brian",
        daemon: async () => client,
        wrapAttach: (command) => command,
      }),
      stop: async () => {},
    },
    merger: createSnapshotMerger({ local: empty }),
    collectFiles: async () => {
      collectionStarted()
      await collectionReleased
      return [...transferredFiles]
    },
  })

  const admitted = coordinator.syncContext({
    directoryName: "workers",
    directory: "/contexts/workers",
    contextId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake",
    fingerprint: "fp-1",
  })
  await enteredCollection
  const stopping = coordinator.stop()
  const stopState = await Promise.race([
    stopping.then(() => "stopped" as const),
    Bun.sleep(20).then(() => "draining" as const),
  ])

  releaseCollection()
  await admitted
  await stopping

  expect(stopState).toBe("draining")
  expect(rpcCalls).toEqual([])
  expect(coordinator.ownershipClaims()).toEqual([])
})

test("coordinator stop cancels an admitted sync RPC before activation", async () => {
  let syncStarted!: () => void
  const enteredSync = new Promise<void>((resolve) => {
    syncStarted = resolve
  })
  let releaseSync!: () => void
  const syncReleased = new Promise<void>((resolve) => {
    releaseSync = resolve
  })
  let syncSignal: AbortSignal | undefined
  const rpcCalls: string[] = []
  const client: DaemonChannelClient = {
    rpc: async (name, input, request) => {
      rpcCalls.push(name)
      if (name === "host.sync") {
        syncSignal = request?.signal
        syncStarted()
        await syncReleased
        if (request?.signal?.aborted) {
          throw new Error('The machine "brian@dev.internal" is unreachable.')
        }
        return {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          activeFingerprint: null,
        }
      }
      return {
        fingerprint: input.fingerprint,
        transferDigest: input.transferDigest,
        revision: 1,
      }
    },
    view: async () => "",
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const coordinator = createRemoteContextCoordinator({
    gateway: {
      resolve: async () => ({
        id: "brian@dev.internal",
        label: "dev-brian",
        daemon: async () => client,
        wrapAttach: (command) => command,
      }),
      stop: async () => {},
    },
    merger: createSnapshotMerger({ local: empty }),
    collectFiles: async () => [...transferredFiles],
  })

  const admitted = coordinator.syncContext({
    directoryName: "workers",
    directory: "/contexts/workers",
    contextId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake",
    fingerprint: "fp-1",
  })
  await enteredSync
  const stopping = coordinator.stop()
  releaseSync()
  await admitted
  await stopping

  expect(syncSignal?.aborted).toBe(true)
  expect(rpcCalls).toEqual(["host.sync"])
})

test("coordinator stop joins an admitted ownership write and forbids its later RPC", async () => {
  let writeStarted!: () => void
  const enteredWrite = new Promise<void>((resolve) => {
    writeStarted = resolve
  })
  let releaseWrite!: () => void
  const writeReleased = new Promise<void>((resolve) => {
    releaseWrite = resolve
  })
  const rpcCalls: string[] = []
  const client: DaemonChannelClient = {
    rpc: async (name, input) => {
      rpcCalls.push(name)
      return name === "host.sync"
        ? {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            activeFingerprint: null,
          }
        : {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            revision: 1,
          }
    },
    view: async () => "",
    readSnapshots: async () => {},
  }
  const coordinator = createRemoteContextCoordinator({
    gateway: {
      resolve: async () => ({
        id: "brian@dev.internal",
        label: "dev-brian",
        daemon: async () => client,
        wrapAttach: (command) => command,
      }),
      stop: async () => {},
    },
    merger: createSnapshotMerger({ local: empty }),
    collectFiles: async () => [...transferredFiles],
    stateDirectory: "/unused-test-ledger",
    openOwnershipLedger: async () => ({
      entries: [],
      replace: async () => {
        writeStarted()
        await writeReleased
      },
    }),
  })

  const admitted = coordinator.syncContext({
    directoryName: "workers",
    directory: "/contexts/workers",
    contextId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake",
    fingerprint: "fp-1",
  })
  await enteredWrite
  const stopping = coordinator.stop()
  expect(
    await Promise.race([
      stopping.then(() => "stopped" as const),
      Bun.sleep(20).then(() => "draining" as const),
    ]),
  ).toBe("draining")

  releaseWrite()
  await admitted
  await stopping

  expect(rpcCalls).toEqual([])
})

test("coordinator stop cancels and joins an admitted activation without publishing it", async () => {
  let activeFingerprint: string | null = null
  let activationStarted!: () => void
  const enteredActivation = new Promise<void>((resolve) => {
    activationStarted = resolve
  })
  let releaseActivation!: () => void
  const activationReleased = new Promise<void>((resolve) => {
    releaseActivation = resolve
  })
  let activationSignal: AbortSignal | undefined
  const client: DaemonChannelClient = {
    rpc: async (name, input, request) => {
      if (name === "host.sync") {
        return {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          activeFingerprint,
        }
      }
      if (input.fingerprint === "fp-2") {
        activationSignal = request?.signal
        activationStarted()
        await activationReleased
        if (request?.signal?.aborted) {
          throw new Error('The machine "brian@dev.internal" is unreachable.')
        }
      }
      activeFingerprint = input.fingerprint as string
      return {
        fingerprint: input.fingerprint,
        transferDigest: input.transferDigest,
        revision: input.fingerprint === "fp-2" ? 2 : 1,
      }
    },
    view: async () => "",
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const merger = createSnapshotMerger({ local: empty })
  const coordinator = createRemoteContextCoordinator({
    gateway: {
      resolve: async () => ({
        id: "brian@dev.internal",
        label: "dev-brian",
        daemon: async () => client,
        wrapAttach: (command) => command,
      }),
      stop: async () => {},
    },
    merger,
    collectFiles: async () => [...transferredFiles],
  })
  const declaration = {
    directoryName: "workers",
    directory: "/contexts/workers",
    contextId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake",
  }

  await coordinator.syncContext({ ...declaration, fingerprint: "fp-1" })
  await coordinator.syncContext({ ...declaration, fingerprint: "fp-2" })
  const activation = coordinator.activate("workers", "fp-2").then(
    () => ({ ok: true as const }),
    (error: unknown) => ({ ok: false as const, error }),
  )
  await enteredActivation
  const stopping = coordinator.stop()
  const stopState = await Promise.race([
    stopping.then(() => "stopped" as const),
    Bun.sleep(20).then(() => "draining" as const),
  ])

  releaseActivation()
  const outcome = await activation
  await stopping

  expect(stopState).toBe("draining")
  expect(activationSignal?.aborted).toBe(true)
  expect(outcome.ok).toBe(false)
  expect(merger.current().contexts[0]?.pendingVersion).toEqual({
    fingerprint: "fp-2",
  })
})

test("coordinator stop cancels and joins an admitted removal without forgetting ownership", async () => {
  let removalStarted!: () => void
  const enteredRemoval = new Promise<void>((resolve) => {
    removalStarted = resolve
  })
  let releaseRemoval!: () => void
  const removalReleased = new Promise<void>((resolve) => {
    releaseRemoval = resolve
  })
  let removalSignal: AbortSignal | undefined
  const client: DaemonChannelClient = {
    rpc: async (name, input, request) => {
      if (name === "host.sync" && input.removed === true) {
        removalSignal = request?.signal
        removalStarted()
        await removalReleased
        if (request?.signal?.aborted) {
          throw new Error('The machine "brian@dev.internal" is unreachable.')
        }
      }
      return name === "host.sync"
        ? {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            activeFingerprint: input.removed === true ? "fp-1" : null,
          }
        : {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            revision: 1,
          }
    },
    view: async () => "",
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const coordinator = createRemoteContextCoordinator({
    gateway: {
      resolve: async () => ({
        id: "brian@dev.internal",
        label: "dev-brian",
        daemon: async () => client,
        wrapAttach: (command) => command,
      }),
      stop: async () => {},
    },
    merger: createSnapshotMerger({ local: empty }),
    collectFiles: async () => [...transferredFiles],
  })
  await coordinator.syncContext({
    directoryName: "workers",
    directory: "/contexts/workers",
    contextId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake",
    fingerprint: "fp-1",
  })

  const removal = coordinator.removeContext("workers")
  await enteredRemoval
  const stopping = coordinator.stop()
  const stopState = await Promise.race([
    stopping.then(() => "stopped" as const),
    Bun.sleep(20).then(() => "draining" as const),
  ])

  releaseRemoval()
  const removed = await removal
  await stopping

  expect(stopState).toBe("draining")
  expect(removalSignal?.aborted).toBe(true)
  expect(removed).toBe(false)
  expect(coordinator.ownershipClaims()).toEqual([
    { contextId: "workers", sourceName: "workers" },
  ])
})

test("coordinator stop closes synchronous condition mutation", async () => {
  const world = fakeWorld([null])
  await world.coordinator.syncContext({
    directoryName: "workers",
    directory: "/contexts/workers",
    contextId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake",
    fingerprint: "fp-1",
  })
  await world.coordinator.stop()
  const stoppedSnapshot = world.merger.current()

  world.coordinator.setReloadFailure("workers", "late reload failure")
  world.coordinator.setCollision("workers", "late collision", "remote")

  expect(world.merger.current()).toEqual(stoppedSnapshot)
})
