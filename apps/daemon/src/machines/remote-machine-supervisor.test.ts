import { testClock } from "../../../../packages/protocol/src/test-clock"
import { beforeEach as beforeRuntime, afterEach as afterRuntime } from "bun:test"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
let runtime: DaemonRuntime
beforeRuntime(() => { runtime = createDaemonRuntime() })
afterRuntime(() => runtime.dispose())
import { StreamObjectError } from "../../../../packages/protocol/src/stream-objects"
import { expect, test } from "bun:test"
import { rmdir, unlink } from "node:fs/promises"
import { join } from "node:path"
import { TEND_BUILD_ID } from "../../../../packages/protocol/src/wire-vocabulary"

import {
  createDaemonChannelClient,
  DaemonStreamCleanupError,
  type DaemonChannelClient,
} from "../transport/daemon-channel-client"
import type { RemoteMachineHandle } from "./remote-stations"
import { createRemoteMachineSupervisor, DEPLOY_ATTEMPT_BOUND_MS, STREAM_OPEN_BOUND_MS } from "./remote-machine-supervisor"
import { createSnapshotMerger, type SnapshotSource } from "../../../../packages/protocol/src/snapshot-merge"
import type { WireSnapshot } from "../state/state-document"
import { ForwardNotListening, MachineUnavailable } from "./machine-failures"
import { RemoteUserServiceProofFailure } from "./remote-user-service"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const machineId = "brian@dev.internal"
const unavailable = (): Error =>
  new MachineUnavailable({ machineId })

const empty: SnapshotSource = {
  current: () => ({ revision: 0, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] }),
  subscribe: () => () => {},
}

const waitFor = async (condition: () => boolean): Promise<void> => {
  for (let turn = 0; !condition() && turn < 100; turn += 1) {
    await Bun.sleep(0)
  }
  expect(condition()).toBe(true)
}

const controlledWait = () => {
  const waits: Array<{
    readonly milliseconds: number
    readonly signal: AbortSignal
    release(): void
  }> = []
  const wait = (milliseconds: number, signal: AbortSignal): Promise<void> =>
    new Promise<void>((resolve) => {
      let settled = false
      const finish = () => {
        if (settled) return
        settled = true
        signal.removeEventListener("abort", finish)
        resolve()
      }
      signal.addEventListener("abort", finish, { once: true })
      waits.push({ milliseconds, signal, release: finish })
    })
  return { wait, waits }
}

const snapshot = (revision = 1): WireSnapshot => ({
  revision,
  homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
  stations: [
    {
      id: "workers",
      title: "Workers",
      updatedRevision: revision,
      draw: { revision },
      childRoles: [],
      view: null,
      sessions: [],
      frame: null,
    },
  ],
})

const inertRpc = async (
  _name: string,
  _input: Record<string, unknown>,
): Promise<unknown> => {
  throw new Error("unexpected rpc")
}

test("first contact adopts one client but stays provisioning until its prepared snapshot publishes", async () => {
  type Handlers = Parameters<DaemonChannelClient["readSnapshots"]>[0]
  let handlers: Handlers | undefined
  let deployments = 0
  const preparation: string[] = []
  const client: DaemonChannelClient = {
  openConversationStream: async () => {
    throw new Error("no conversation stream in this fixture")
  },
    rpc: inertRpc,
    view: async () => "",
    ping: async () => true,
    readSnapshots: async (next) => {
      handlers = next
      await new Promise<void>((resolve) =>
        next.signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const machine: RemoteMachineHandle = {
    id: machineId,
    label: "dev-brian",
    deployDaemon: async () => {
      deployments += 1
      return client
    },
    wrapAttach: (command) => command,
  }
  const merger = createSnapshotMerger({ local: empty })
  const snapshots = merger.machine(machine.id, machine.label)
  snapshots.registerStation("workers", "Workers")
  const supervisor = createRemoteMachineSupervisor({ runtime,
    machine,
    snapshots,
    prepareSnapshot: async (_client, next) => {
      preparation.push(`prepared-${next.revision}`)
    },
  })

  await expect(supervisor.connect()).resolves.toBe(client)
  expect(deployments).toBe(1)
  expect(supervisor.currentClient()).toBe(client)
  await waitFor(() => handlers !== undefined)
  expect(merger.current().stations[0]?.frame?.kind).toBe("provisioning")

  handlers!.onOpen({ daemonInstanceId: "daemon", streamId: "stream" })
  expect(merger.current().stations[0]?.frame?.kind).toBe("provisioning")
  await handlers!.onSnapshot(snapshot())

  expect(preparation).toEqual(["prepared-1"])
  expect(merger.current().stations[0]?.frame).toBeNull()
  await supervisor.stop()
})

test("an unavailable first convergence returns promptly and heals in the background", async () => {
  const waits = controlledWait()
  let deployments = 0
  let streamAttempts = 0
  const client: DaemonChannelClient = {
  openConversationStream: async () => {
    throw new Error("no conversation stream in this fixture")
  },
    rpc: inertRpc,
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ signal }) => {
      streamAttempts += 1
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const merger = createSnapshotMerger({ local: empty })
  const snapshots = merger.machine(machineId, "dev-brian")
  snapshots.registerStation("workers", "Workers")
  const supervisor = createRemoteMachineSupervisor({ runtime,
    machine: {
      id: machineId,
      deployDaemon: async () => {
        deployments += 1
        if (deployments === 1) throw unavailable()
        return client
      },
    },
    snapshots,
    prepareSnapshot: async () => {},
    wait: waits.wait,
  })

  await expect(supervisor.connect()).resolves.toBeUndefined()
  expect(deployments).toBe(1)
  expect(merger.current().stations[0]?.frame?.kind).toBe("reconnecting")
  await waitFor(() => waits.waits.length === 1)
  expect(waits.waits[0]?.milliseconds).toBe(100)

  waits.waits[0]!.release()
  await waitFor(() => streamAttempts === 1)
  expect(deployments).toBe(2)
  expect(supervisor.currentClient()).toBeUndefined()
  expect(merger.current().stations[0]?.frame?.kind).toBe("reconnecting")
  await supervisor.stop()
})

test("an explicit connect cancels unavailable backoff and shares the next attempt", async () => {
  const waits = controlledWait()
  let deployments = 0
  const client: DaemonChannelClient = {
  openConversationStream: async () => {
    throw new Error("no conversation stream in this fixture")
  },
    rpc: inertRpc,
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const supervisor = createRemoteMachineSupervisor({ runtime,
    machine: {
      id: machineId,
      deployDaemon: async () => {
        deployments += 1
        if (deployments === 1) throw unavailable()
        return client
      },
    },
    snapshots: createSnapshotMerger({ local: empty }).machine(
      machineId,
      "dev-brian",
    ),
    prepareSnapshot: async () => {},
    wait: waits.wait,
  })

  await supervisor.connect()
  await waitFor(() => waits.waits.length === 1)
  const first = supervisor.connect()
  const second = supervisor.connect()

  expect(waits.waits[0]?.signal.aborted).toBe(true)
  await expect(Promise.all([first, second])).resolves.toEqual([client, client])
  expect(deployments).toBe(2)
  await supervisor.stop()
})

test("an immediate connect after unavailable skips a backoff not yet installed", async () => {
  const waits = controlledWait()
  let deployments = 0
  const client: DaemonChannelClient = {
  openConversationStream: async () => {
    throw new Error("no conversation stream in this fixture")
  },
    rpc: inertRpc,
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const supervisor = createRemoteMachineSupervisor({ runtime,
    machine: {
      id: machineId,
      deployDaemon: async () => {
        deployments += 1
        if (deployments === 1) throw unavailable()
        return client
      },
    },
    snapshots: createSnapshotMerger({ local: empty }).machine(
      machineId,
      "dev-brian",
    ),
    prepareSnapshot: async () => {},
    wait: waits.wait,
  })

  await supervisor.connect()
  const reconnecting = supervisor.connect()
  await Bun.sleep(0)
  const waitsBeforeAttempt = waits.waits.length
  waits.waits[0]?.release()

  await expect(reconnecting).resolves.toBe(client)
  expect(waitsBeforeAttempt).toBe(0)
  expect(deployments).toBe(2)
  await supervisor.stop()
})

test("a fatal convergence is preserved for its caller and retried after the backoff", async () => {
  const waits = controlledWait()
  const fatal = new Error("ssh: connect to host dev-brian port 22: Connection refused")
  let deployments = 0
  const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: inertRpc,
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const supervisor = createRemoteMachineSupervisor({ runtime,
    machine: {
      id: machineId,
      deployDaemon: async () => {
        deployments += 1
        if (deployments === 1) throw fatal
        return client
      },
    },
    snapshots: createSnapshotMerger({ local: empty }).machine(
      machineId,
      "dev-brian",
    ),
    prepareSnapshot: async () => {},
    wait: waits.wait,
  })

  await expect(supervisor.connect()).rejects.toBe(fatal)
  await waitFor(() => waits.waits.length === 1)
  expect(deployments).toBe(1)
  expect(waits.waits[0]!.milliseconds).toBe(100)
  waits.waits[0]!.release()
  await waitFor(() => deployments === 2)
  expect(deployments).toBe(2)
  expect(supervisor.currentClient()).toBeUndefined()
  await expect(supervisor.connect()).resolves.toBe(client)
  await supervisor.stop()
})

test("a cleanup failure parks the machine: no retry of its own, every connect re-throws it", async () => {
  const waits = controlledWait()
  const fatal = new DaemonStreamCleanupError(
    "the deployment lock could not be released",
  )
  let deployments = 0
  const client: DaemonChannelClient = {
  openConversationStream: async () => {
    throw new Error("no conversation stream in this fixture")
  },
    rpc: inertRpc,
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const supervisor = createRemoteMachineSupervisor({ runtime,
    machine: {
      id: machineId,
      deployDaemon: async () => {
        deployments += 1
        if (deployments === 1) throw fatal
        return client
      },
    },
    snapshots: createSnapshotMerger({ local: empty }).machine(
      machineId,
      "dev-brian",
    ),
    prepareSnapshot: async () => {},
    wait: waits.wait,
  })

  await expect(supervisor.connect()).rejects.toBe(fatal)
  await Bun.sleep(0)
  expect(deployments).toBe(1)
  expect(waits.waits).toHaveLength(0)
  await expect(supervisor.connect()).rejects.toBe(fatal)
  expect(deployments).toBe(1)
  await expect(supervisor.stop()).rejects.toBe(fatal)
})

test("three consecutive pre-open failures escalate once and both deployment and open reset the counter", async () => {
  const waits = controlledWait()
  const behaviors = [
    "fail",
    "fail",
    "fail",
    "open-close",
    "fail",
    "fail",
    "hold",
  ] as const
  let deployments = 0
  let streamAttempts = 0
  const client: DaemonChannelClient = {
  openConversationStream: async () => {
    throw new Error("no conversation stream in this fixture")
  },
    rpc: inertRpc,
    view: async () => "",
    ping: async () => true,
    readSnapshots: async (handlers) => {
      const behavior = behaviors[streamAttempts]
      streamAttempts += 1
      if (behavior === "fail") throw unavailable()
      if (behavior === "open-close") {
        handlers.onOpen({
          daemonInstanceId: `daemon-${streamAttempts}`,
          streamId: `stream-${streamAttempts}`,
        })
        handlers.onClosed()
        return
      }
      await new Promise<void>((resolve) =>
        handlers.signal?.addEventListener("abort", () => resolve(), {
          once: true,
        }),
      )
    },
  }
  const supervisor = createRemoteMachineSupervisor({ runtime,
    machine: {
      id: machineId,
      deployDaemon: async () => {
        deployments += 1
        return client
      },
    },
    snapshots: createSnapshotMerger({ local: empty }).machine(
      machineId,
      "dev-brian",
    ),
    prepareSnapshot: async () => {},
    wait: waits.wait,
  })

  await supervisor.connect()
  for (let index = 0; index < 6; index += 1) {
    await waitFor(() => waits.waits.length > index)
    waits.waits[index]!.release()
  }
  await waitFor(() => streamAttempts === 7)

  expect(waits.waits.map(({ milliseconds }) => milliseconds)).toEqual([
    100,
    200,
    400,
    100,
    200,
    400,
  ])
  expect(deployments).toBe(2)
  await supervisor.stop()
})

test("opens that fail while the link redials reconnect the stream and never redeploy", async () => {
  const waits = controlledWait()
  const behaviors = ["reset", "redialing", "redialing", "redialing", "redialing", "hold"] as const
  let deployments = 0
  let streamAttempts = 0
  let opened = false
  const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: inertRpc,
    view: async () => "",
    ping: async () => true,
    readSnapshots: async (handlers) => {
      const behavior = behaviors[streamAttempts]
      streamAttempts += 1
      if (behavior === "reset") throw unavailable()
      if (behavior === "redialing") throw new ForwardNotListening({ machineId, reason: "transport" })
      handlers.onOpen({ daemonInstanceId: "daemon", streamId: "stream" })
      opened = true
      await new Promise<void>((resolve) =>
        handlers.signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const supervisor = createRemoteMachineSupervisor({ runtime,
    machine: {
      id: machineId,
      deployDaemon: async () => {
        deployments += 1
        return client
      },
    },
    snapshots: createSnapshotMerger({ local: empty }).machine(machineId, "dev-brian"),
    prepareSnapshot: async () => {},
    wait: waits.wait,
  })

  await supervisor.connect()
  for (let index = 0; index < 5; index += 1) {
    await waitFor(() => waits.waits.length > index)
    waits.waits[index]!.release()
  }
  await waitFor(() => opened)

  expect(streamAttempts).toBe(6)
  expect(deployments).toBe(1)
  await supervisor.stop()
})

test("a link that needs sign-in says so and waits, without retrying, until a re-arm finds the person signed in", async () => {
  const waits = controlledWait()
  let signedIn = false
  let deployments = 0
  let streamAttempts = 0
  const client: DaemonChannelClient = {
    openConversationStream: async () => { throw new Error("no conversation stream in this fixture") },
    rpc: inertRpc,
    view: async () => "",
    ping: async () => true,
    readSnapshots: async (handlers) => {
      streamAttempts += 1
      if (!signedIn) throw new ForwardNotListening({ machineId, reason: "auth-required" })
      handlers.onOpen({ daemonInstanceId: "daemon", streamId: `stream-${streamAttempts}` })
      await handlers.onSnapshot(snapshot(streamAttempts))
      await new Promise<void>((resolve) => handlers.signal?.addEventListener("abort", () => resolve(), { once: true }))
    },
  }
  const merger = createSnapshotMerger({ local: empty })
  const snapshots = merger.machine(machineId, "dev-brian")
  snapshots.registerStation("workers", "Workers")
  const supervisor = createRemoteMachineSupervisor({ runtime,
    machine: {
      id: machineId,
      deployDaemon: async () => {
        deployments += 1
        if (deployments > 1 && !signedIn) throw new MachineUnavailable({ machineId, reason: "auth-required" })
        return client
      },
    },
    snapshots,
    prepareSnapshot: async () => {},
    wait: waits.wait,
  })
  const settle = async () => { for (let turn = 0; turn < 20; turn += 1) await Bun.sleep(0) }
  await supervisor.connect()
  await waitFor(() => merger.current().stations[0]?.frame?.reason === "auth-required")
  await settle()
  expect(merger.current().stations[0]?.frame?.detail).toBe('The machine "brian@dev.internal" needs you to sign in again.')
  expect(waits.waits).toHaveLength(0)

  expect(await supervisor.connect()).toBeUndefined()
  await settle()
  expect(deployments).toBe(1)

  supervisor.rearm()
  await waitFor(() => deployments === 2)
  await settle()
  expect(waits.waits).toHaveLength(0)
  expect(merger.current().stations[0]?.frame).toMatchObject({ reason: "auth-required" })

  signedIn = true
  supervisor.rearm()
  await waitFor(() => snapshots.connectionState().kind === "connected")
  expect(deployments).toBe(3)
  expect(merger.current().stations[0]?.frame).toBeNull()
  await supervisor.stop()
})

test("a sign-in that lands while a signed-out attempt is still failing is not lost: the attempt after it connects", async () => {
  const waits = controlledWait()
  let signedIn = false
  let deployments = 0
  const failing: Array<(error: unknown) => void> = []
  const client: DaemonChannelClient = {
    openConversationStream: async () => { throw new Error("no conversation stream in this fixture") },
    rpc: inertRpc,
    view: async () => "",
    ping: async () => true,
    readSnapshots: async (handlers) => {
      if (!signedIn) throw new ForwardNotListening({ machineId, reason: "auth-required" })
      handlers.onOpen({ daemonInstanceId: "daemon", streamId: "stream" })
      await handlers.onSnapshot(snapshot(1))
      await new Promise<void>((resolve) => handlers.signal?.addEventListener("abort", () => resolve(), { once: true }))
    },
  }
  const merger = createSnapshotMerger({ local: empty })
  const snapshots = merger.machine(machineId, "dev-brian")
  snapshots.registerStation("workers", "Workers")
  const supervisor = createRemoteMachineSupervisor({ runtime,
    machine: {
      id: machineId,
      deployDaemon: async () => {
        deployments += 1
        if (deployments === 1 || signedIn && deployments > 2) return client
        return new Promise<DaemonChannelClient>((_resolve, reject) => { failing.push(reject) })
      },
    },
    snapshots,
    prepareSnapshot: async () => {},
    wait: waits.wait,
  })
  await supervisor.connect()
  await waitFor(() => merger.current().stations[0]?.frame?.reason === "auth-required")

  supervisor.rearm()
  await waitFor(() => failing.length === 1)
  signedIn = true
  supervisor.rearm()
  failing[0]!(new MachineUnavailable({ machineId, reason: "auth-required" }))

  await waitFor(() => snapshots.connectionState().kind === "connected")
  expect(deployments).toBe(3)
  expect(waits.waits).toHaveLength(0)
  await supervisor.stop()
})

test("unavailable convergence uses the bounded retry schedule", async () => {
  const waits = controlledWait()
  let deployments = 0
  const supervisor = createRemoteMachineSupervisor({ runtime,
    machine: {
      id: machineId,
      deployDaemon: async () => {
        deployments += 1
        throw unavailable()
      },
    },
    snapshots: createSnapshotMerger({ local: empty }).machine(
      machineId,
      "dev-brian",
    ),
    prepareSnapshot: async () => {},
    wait: waits.wait,
  })

  await supervisor.connect()
  for (let index = 0; index < 6; index += 1) {
    await waitFor(() => waits.waits.length > index)
    waits.waits[index]!.release()
  }
  await waitFor(() => waits.waits.length === 7)

  expect(waits.waits.slice(0, 7).map(({ milliseconds }) => milliseconds)).toEqual([
    100,
    200,
    400,
    800,
    1_600,
    3_200,
    6_400,
  ])
  expect(deployments).toBe(7)
  await supervisor.stop()
})

test("stop cancels a held backoff without a manual release and freezes attempts", async () => {
  const waits = controlledWait()
  let deployments = 0
  const supervisor = createRemoteMachineSupervisor({ runtime,
    machine: {
      id: machineId,
      deployDaemon: async () => {
        deployments += 1
        throw unavailable()
      },
    },
    snapshots: createSnapshotMerger({ local: empty }).machine(
      machineId,
      "dev-brian",
    ),
    prepareSnapshot: async () => {},
    wait: waits.wait,
  })

  await supervisor.connect()
  await waitFor(() => waits.waits.length === 1)
  await expect(supervisor.stop()).resolves.toBeUndefined()
  expect(waits.waits[0]?.signal.aborted).toBe(true)
  expect(deployments).toBe(1)
  await Bun.sleep(0)
  expect(deployments).toBe(1)
  await expect(supervisor.connect()).resolves.toBeUndefined()
})

test("stop propagates a stream cleanup failure while dropping the adopted client", async () => {
  const cleanup = new DaemonStreamCleanupError(unavailable().message)
  let streamStarted!: () => void
  const started = new Promise<void>((resolve) => {
    streamStarted = resolve
  })
  const client: DaemonChannelClient = {
  openConversationStream: async () => {
    throw new Error("no conversation stream in this fixture")
  },
    rpc: inertRpc,
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ signal }) => {
      streamStarted()
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
      throw cleanup
    },
  }
  const supervisor = createRemoteMachineSupervisor({ runtime,
    machine: {
      id: machineId,
      deployDaemon: async () => client,
    },
    snapshots: createSnapshotMerger({ local: empty }).machine(
      machineId,
      "dev-brian",
    ),
    prepareSnapshot: async () => {},
  })

  await supervisor.connect()
  await started
  await expect(supervisor.stop()).rejects.toBe(cleanup)
  expect(supervisor.currentClient()).toBeUndefined()
})

const deferred = <A>() => {
  let resolve!: (value: A) => void
  const promise = new Promise<A>((done) => { resolve = done })
  return { promise, resolve }
}

const fixtureClient = (
  readSnapshots: DaemonChannelClient["readSnapshots"],
): DaemonChannelClient => ({
  rpc: inertRpc,
  view: async () => "",
  openConversationStream: async () => { throw new Error("unexpected conversation") },
  ping: async () => true,
  readSnapshots,
})

type SupervisorOptions = Parameters<typeof createRemoteMachineSupervisor>[0]

const fixtureSupervisor = (
  deployDaemon: () => Promise<DaemonChannelClient>,
  overrides: {
    readonly snapshots?: SupervisorOptions["snapshots"]
    readonly wait?: NonNullable<SupervisorOptions["wait"]>
  } = {},
) =>
  createRemoteMachineSupervisor({ runtime,
    machine: { id: machineId, deployDaemon },
    snapshots: createSnapshotMerger({ local: empty }).machine(machineId, "dev"),
    prepareSnapshot: async () => {},
    ...overrides,
  })

test("stop joins an admitted deployment but promptly releases its shared callers", async () => {
  const deployment = deferred<DaemonChannelClient>()
  let deployments = 0
  let streams = 0
  const client = fixtureClient(async () => { streams += 1 })
  const supervisor = fixtureSupervisor(() => {
    deployments += 1
    return deployment.promise
  })
  const first = supervisor.connect()
  const second = supervisor.connect()
  await waitFor(() => deployments === 1)
  let drained = false
  const stopping = supervisor.stop()
  expect(supervisor.stop()).toBe(stopping)
  void stopping.then(() => { drained = true })
  await expect(Promise.all([first, second])).resolves.toEqual([undefined, undefined])
  await Bun.sleep(0)
  expect(drained).toBe(false)
  deployment.resolve(client)
  await stopping
  expect(streams).toBe(0)
  expect(supervisor.currentClient()).toBeUndefined()
})

test("stop aborts the stream immediately and joins its actual resource drain", async () => {
  const release = deferred<void>()
  let signal: AbortSignal | undefined
  let readers = 0
  const client = fixtureClient(async (handlers) => {
    signal = handlers.signal
    readers += 1
    await release.promise
    readers -= 1
  })
  const supervisor = fixtureSupervisor(async () => client)
  await supervisor.connect()
  await waitFor(() => readers === 1)
  let drained = false
  const stopping = supervisor.stop()
  void stopping.then(() => { drained = true })
  expect(signal?.aborted).toBe(true)
  await Bun.sleep(0)
  expect(drained).toBe(false)
  release.resolve()
  await stopping
  expect(readers).toBe(0)
})

test("a snapshot prepared after stop cannot publish or run its post-publication action", async () => {
  const preparation = deferred<void>()
  let preparing = false
  let publishedAction = 0
  let handlers: Parameters<DaemonChannelClient["readSnapshots"]>[0] | undefined
  const client = fixtureClient(async (next) => {
    handlers = next
    await new Promise<void>((resolve) => next.signal?.addEventListener("abort", () => resolve(), { once: true }))
  })
  const merger = createSnapshotMerger({ local: empty })
  const snapshots = merger.machine(machineId, "dev")
  snapshots.registerStation("workers", "Workers")
  const supervisor = createRemoteMachineSupervisor({ runtime,
    machine: { id: machineId, deployDaemon: async () => client },
    snapshots,
    prepareSnapshot: async () => {
      preparing = true
      await preparation.promise
      return () => { publishedAction += 1 }
    },
  })
  await supervisor.connect()
  await waitFor(() => handlers !== undefined)
  handlers!.onOpen({ daemonInstanceId: "daemon", streamId: "stream" })
  const preparingSnapshot = handlers!.onSnapshot(snapshot())
  await waitFor(() => preparing)
  const stopping = supervisor.stop()
  preparation.resolve()
  await preparingSnapshot
  await stopping
  expect(publishedAction).toBe(0)
  expect(merger.current().stations[0]?.draw).not.toEqual({ revision: 1 })
})

test("runtime disposal waits for an actual child process exit owned by the snapshot reader", async () => {
  let child: ReturnType<typeof Bun.spawn> | undefined
  let exited = false
  const ready = deferred<void>()
  const client = fixtureClient(async ({ signal }) => {
    const processChild = Bun.spawn([process.execPath, "-e", 'process.on("SIGTERM", () => setTimeout(() => process.exit(0), 20)); console.log("ready"); setInterval(() => {}, 1000)'], { stdout: "pipe", stderr: "ignore" })
    child = processChild
    const output = processChild.stdout.getReader()
    await output.read()
    output.releaseLock()
    ready.resolve()
    const abort = () => child!.kill()
    signal?.addEventListener("abort", abort, { once: true })
    try {
      await child.exited
      exited = true
    } finally {
      signal?.removeEventListener("abort", abort)
    }
  })
  const supervisor = fixtureSupervisor(async () => client)
  await supervisor.connect()
  await ready.promise
  const stopping = runtime.dispose()
  await expect(supervisor.connect()).resolves.toBeUndefined()
  await stopping
  expect(exited).toBe(true)
  expect(child!.exitCode !== null || child!.signalCode !== null).toBe(true)
})

test("repeated reconnect and stop leave no readers or waits, with no idle retries", async () => {
  const cycles = 20
  let readers = 0
  let deployments = 0
  let totalStreams = 0
  for (let cycle = 0; cycle < cycles; cycle += 1) {
    let attempts = 0
    const client = fixtureClient(async ({ signal }) => {
      totalStreams += 1
      attempts += 1
      if (attempts <= 3) throw unavailable()
      readers += 1
      await new Promise<void>((resolve) => signal?.addEventListener("abort", () => resolve(), { once: true }))
      readers -= 1
    })
    const supervisor = createRemoteMachineSupervisor({ runtime,
      machine: { id: machineId, deployDaemon: async () => { deployments += 1; return client } },
      snapshots: createSnapshotMerger({ local: empty }).machine(machineId, "dev"),
      prepareSnapshot: async () => {},
      wait: async () => {},
    })
    await supervisor.connect()
    await waitFor(() => readers === 1)
    await expect(supervisor.connect()).resolves.toBe(client)
    await supervisor.stop()
    expect(readers).toBe(0)
  }
  let idleStreams = 0
  const idleClient = fixtureClient(async ({ signal }) => {
    idleStreams += 1
    readers += 1
    await new Promise<void>((resolve) => signal?.addEventListener("abort", () => resolve(), { once: true }))
    readers -= 1
  })
  const idleSupervisor = fixtureSupervisor(async () => idleClient)
  await idleSupervisor.connect()
  await waitFor(() => readers === 1)
  const beforeIdle = deployments
  await Bun.sleep(10)
  expect(deployments).toBe(beforeIdle)
  expect(deployments).toBe(cycles * 2)
  expect(totalStreams).toBe(cycles * 4)
  expect(readers).toBe(1)
  expect(idleStreams).toBe(1)
  await idleSupervisor.stop()
  expect(readers).toBe(0)
})


test("stop joins the real channel reader's asynchronous body cancellation", async () => {
  const release = deferred<void>()
  const cancelling = deferred<void>()
  let cancellations = 0
  let released = false
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode("invalid protocol\n"))
    },
    async cancel() {
      cancellations += 1
      cancelling.resolve()
      await release.promise
      released = true
    },
  })
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
    machineId,
    socketPath: "/unused-supervisor-fixture.sock",
    fetch: async () => new Response(body, {
      headers: { "content-type": "application/x-ndjson" },
    }),
  })
  const supervisor = fixtureSupervisor(async () => client)
  await supervisor.connect()
  await cancelling.promise
  let stopped = false
  const stopping = supervisor.stop().then(() => { stopped = true })
  await Bun.sleep(0)
  expect(stopped).toBe(false)
  release.resolve()
  await stopping
  expect(released).toBe(true)
  expect(cancellations).toBe(1)
})


test("stop aborts an actual Unix socket fetch and releases its server stream", async () => {
  const waitForTransport = async (condition: () => boolean) => {
    while (!condition()) await Bun.sleep(5)
    expect(condition()).toBe(true)
  }
  const directory = await temporary.create("tend-supervisor-")
  const socketPath = join(directory, "daemon.sock")
  let opened = false
  let cancelled = false
  const server = Bun.serve({
    unix: socketPath,
    fetch: () => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        const identity = { protocolVersion: 1, daemonInstanceId: "fixture", streamId: "stream" }
        controller.enqueue(new TextEncoder().encode([
          { ...identity, sequence: 0, type: "hello", buildId: TEND_BUILD_ID },
          { ...identity, sequence: 1, type: "status", status: "ready" },
        ].map(line => JSON.stringify(line)).join("\n") + "\n"))
      },
      cancel() { cancelled = true },
    }), { headers: { "content-type": "application/x-ndjson" } }),
  })
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers, machineId, socketPath })
  const supervisor = fixtureSupervisor(async () => ({
    ...client,
    ping: async () => true,
    readSnapshots: (handlers) => client.readSnapshots({
      ...handlers,
      onOpen: (identity) => { opened = true; handlers.onOpen(identity) },
    }),
  }))
  try {
    await supervisor.connect()
    await waitForTransport(() => opened)
    await supervisor.stop()
    await waitForTransport(() => cancelled)
    expect(supervisor.currentClient()).toBeUndefined()
  } finally {
    await supervisor.stop()
    await server.stop(true)
    await unlink(socketPath).catch(() => {})
    await rmdir(directory)
  }
})

test("stop preserves an unexpected lifecycle failure instead of reporting a clean drain", async () => {
  const failure = new Error("snapshot owner failed")
  const snapshots = createSnapshotMerger({ local: empty }).machine(machineId, "dev")
  const outcome = deferred<unknown>()
  let failures = 0
  const supervisor = fixtureSupervisor(async () => { throw unavailable() }, {
    snapshots: { ...snapshots, setState: () => {
      failures += 1
      if (failures === 2) {
        queueMicrotask(() => {
          void supervisor.stop().then(
            () => outcome.resolve(undefined),
            error => outcome.resolve(error),
          )
        })
      }
      throw failure
    } },
  })
  void supervisor.connect()
  expect(await outcome.promise).toBe(failure)
})

test("an explicit request consumed during cancelled backoff does not trigger a second retry", async () => {
  const waits = controlledWait()
  let deployments = 0
  const supervisor = fixtureSupervisor(
    async () => { deployments += 1; throw unavailable() },
    { wait: waits.wait },
  )
  await supervisor.connect()
  await waitFor(() => waits.waits.length === 1)
  await supervisor.connect()
  await waitFor(() => waits.waits.length === 2)
  expect(deployments).toBe(2)
  expect(waits.waits.map(wait => wait.milliseconds)).toEqual([100, 100])
  await supervisor.stop()
})

test("a caller joins an automatic deployment already in progress", async () => {
  const waits = controlledWait()
  const deployment = deferred<DaemonChannelClient>()
  let deployments = 0
  const client = fixtureClient(async ({ signal }) => {
    await new Promise<void>(resolve => signal?.addEventListener("abort", () => resolve(), { once: true }))
  })
  const supervisor = fixtureSupervisor(async () => {
    deployments += 1
    if (deployments === 1) throw unavailable()
    return deployment.promise
  }, { wait: waits.wait })
  await supervisor.connect()
  await waitFor(() => waits.waits.length === 1)
  waits.waits[0]!.release()
  await waitFor(() => deployments === 2)
  const first = supervisor.connect()
  expect(supervisor.connect()).toBe(first)
  deployment.resolve(client)
  await expect(first).resolves.toBe(client)
  expect(deployments).toBe(2)
  await supervisor.stop()
})

test("unexpected lifecycle termination closes admission for later connect calls", async () => {
  const failure = new Error("snapshot owner failed")
  let failures = 0
  const snapshots = createSnapshotMerger({ local: empty }).machine(machineId, "dev")
  const supervisor = fixtureSupervisor(async () => { throw unavailable() }, {
    snapshots: { ...snapshots, setState: () => { failures += 1; throw failure } },
  })
  void supervisor.connect()
  try {
    await waitFor(() => failures === 2)
    await Bun.sleep(0)
    await supervisor.connect()
  } finally {
    await supervisor.stop().catch(() => undefined)
  }
})


test("the production retry timer is interrupted by explicit connect and stop", async () => {
  let deployments = 0
  const supervisor = fixtureSupervisor(async () => { deployments += 1; throw unavailable() })
  try {
    await supervisor.connect()
    await Bun.sleep(0)
    const before = deployments
    await supervisor.connect()
    expect(deployments).toBe(before + 1)
    await Bun.sleep(0)
    await supervisor.stop()
    const stoppedAt = deployments
    await Bun.sleep(150)
    expect(deployments).toBe(stoppedAt)
    await expect(supervisor.connect()).resolves.toBeUndefined()
    expect(deployments).toBe(stoppedAt)
  } finally {
    await supervisor.stop()
  }
})


test("a deterministic stream refusal parks automatic work until an explicit retry", async () => {
  const waits = controlledWait()
  const fatal = new StreamObjectError("resource-limit", "Board exceeds the decoded budget.")
  let deployments = 0
  let streams = 0
  const client: DaemonChannelClient = {
    openConversationStream: async () => { throw new Error("unused") },
    rpc: inertRpc,
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ signal }) => {
      streams += 1
      if (streams === 1) throw fatal
      await new Promise<void>((resolve) => signal?.addEventListener("abort", () => resolve(), { once: true }))
    },
  }
  const supervisor = createRemoteMachineSupervisor({ runtime,
    machine: { id: machineId, deployDaemon: async () => { deployments += 1; return client } },
    snapshots: createSnapshotMerger({ local: empty }).machine(machineId, "dev-brian"),
    prepareSnapshot: async () => {}, wait: waits.wait,
  })
  await supervisor.connect()
  await waitFor(() => streams === 1 && supervisor.currentClient() === undefined)
  expect(waits.waits).toHaveLength(0)
  await expect(supervisor.connect()).rejects.toBe(fatal)
  await supervisor.connect()
  await waitFor(() => streams === 2)
  expect(deployments).toBe(2)
  await supervisor.stop()
})

test("failed opens count the attempt, name the reason, exhaust past the grace window and start over on rearm", async () => {
  const waits = controlledWait()
  let clock = 0
  let streamAttempts = 0
  let mode: "refuse" | "hold" = "refuse"
  const client: DaemonChannelClient = {
    openConversationStream: async () => { throw new Error("no conversation stream in this fixture") },
    rpc: inertRpc,
    view: async () => "",
    ping: async () => true,
    readSnapshots: async (handlers) => {
      streamAttempts += 1
      if (mode === "refuse") throw new MachineUnavailable({ machineId, reason: "skew" })
      handlers.onOpen({ daemonInstanceId: "daemon", streamId: `stream-${streamAttempts}` })
      await handlers.onSnapshot(snapshot(streamAttempts))
      await new Promise<void>((resolve) => handlers.signal?.addEventListener("abort", () => resolve(), { once: true }))
    },
  }
  const merger = createSnapshotMerger({ local: empty })
  const snapshots = merger.machine(machineId, "dev-brian")
  snapshots.registerStation("workers", "Workers")
  const supervisor = createRemoteMachineSupervisor({ runtime,
    machine: { id: machineId, deployDaemon: async () => client },
    snapshots,
    prepareSnapshot: async () => {},
    wait: waits.wait,
    now: () => clock,
    graceMs: 1_000,
  })
  await supervisor.connect()
  await waitFor(() => waits.waits.length === 1)
  expect(snapshots.connectionState()).toEqual({ kind: "reconnect-failed", attempt: 1, reason: "skew" })
  expect(merger.current().stations[0]?.frame?.detail).toBe(
    'The machine "brian@dev.internal" is unreachable. Reconnect attempt 1 failed: the daemon is another Tend build.',
  )
  waits.waits[0]!.release()
  await waitFor(() => waits.waits.length === 2)
  expect(snapshots.connectionState()).toEqual({ kind: "reconnect-failed", attempt: 2, reason: "skew" })
  clock = 5_000
  waits.waits[1]!.release()
  await waitFor(() => waits.waits.length === 3)
  expect(snapshots.connectionState()).toEqual({ kind: "exhausted", attempts: 3, reason: "skew" })
  expect(waits.waits.map(({ milliseconds }) => milliseconds)).toEqual([100, 200, 400])
  mode = "hold"
  supervisor.rearm()
  await waitFor(() => streamAttempts === 4)
  expect(snapshots.connectionState()).toEqual({ kind: "connected" })
  expect(merger.current().stations[0]?.frame).toBeNull()
  await supervisor.stop()
})

test("a re-arm while the stream is up leaves no marker: the next drop still pauses before its first attempt", async () => {
  const waits = controlledWait()
  let streamAttempts = 0
  let endStream: (() => void) | undefined
  const client: DaemonChannelClient = {
    openConversationStream: async () => { throw new Error("no conversation stream in this fixture") },
    rpc: inertRpc,
    view: async () => "",
    ping: async () => true,
    readSnapshots: async (handlers) => {
      streamAttempts += 1
      handlers.onOpen({ daemonInstanceId: "daemon", streamId: `stream-${streamAttempts}` })
      await handlers.onSnapshot(snapshot(streamAttempts))
      await new Promise<void>((resolve) => {
        endStream = resolve
        handlers.signal?.addEventListener("abort", () => resolve(), { once: true })
      })
    },
  }
  const merger = createSnapshotMerger({ local: empty })
  const snapshots = merger.machine(machineId, "dev-brian")
  const supervisor = createRemoteMachineSupervisor({ runtime,
    machine: { id: machineId, deployDaemon: async () => client },
    snapshots,
    prepareSnapshot: async () => {},
    wait: waits.wait,
  })
  await supervisor.connect()
  await waitFor(() => endStream !== undefined)
  expect(snapshots.connectionState()).toEqual({ kind: "connected" })
  supervisor.rearm()
  await Bun.sleep(0)
  expect(streamAttempts).toBe(1)
  endStream!()
  await waitFor(() => waits.waits.length === 1)
  expect(streamAttempts).toBe(1)
  expect(snapshots.connectionState()).toEqual({ kind: "reconnecting", attempt: 1, reason: "transport" })
  supervisor.rearm()
  await waitFor(() => streamAttempts === 2)
  expect(waits.waits[0]!.signal.aborted).toBe(true)
  await supervisor.stop()
})

test("a deployment that finds no daemon says daemon-not-running", async () => {
  const waits = controlledWait()
  const snapshots = createSnapshotMerger({ local: empty }).machine(machineId, "dev-brian")
  const supervisor = createRemoteMachineSupervisor({ runtime,
    machine: { id: machineId, deployDaemon: async () => { throw new MachineUnavailable({ machineId, reason: "daemon-not-running" }) } },
    snapshots,
    prepareSnapshot: async () => {},
    wait: waits.wait,
  })
  await supervisor.connect()
  expect(snapshots.connectionState()).toEqual({ kind: "daemon-not-running" })
  await supervisor.stop()
})

test("a busy stream is narrated as backpressure and does not redeploy a live machine", async () => {
  const waits = controlledWait()
  let deployments = 0, streams = 0
  const { encodeStreamObjectFailure } = await import("../../../../packages/protocol/src/stream-objects")
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers, socketPath: "/tmp/busy-remote.sock", machineId,
    fetch: async () => {
      streams += 1
      return new Response(Buffer.from(encodeStreamObjectFailure(new StreamObjectError("resource-busy", "the peer's encoder is busy"))),
        { headers: { "content-type": "application/x-ndjson" } })
    },
    report: () => {},
  })
  const merger = createSnapshotMerger({ local: empty })
  const snapshots = merger.machine(machineId, "dev-brian")
  snapshots.registerStation("workers", "Workers")
  const supervisor = createRemoteMachineSupervisor({ runtime,
    machine: { id: machineId, deployDaemon: async () => { deployments += 1; return client } },
    snapshots, prepareSnapshot: async () => {}, wait: waits.wait,
  })
  await supervisor.connect()
  await waitFor(() => waits.waits.length === 1)
  expect(snapshots.connectionState()).toEqual({ kind: "reconnecting", attempt: 1, reason: "backpressure" })
  expect(merger.current().stations[0]?.frame?.detail).toContain("the stream is busy; retrying")
  expect(merger.current().stations[0]?.frame?.detail).not.toContain("the connection dropped")
  for (let attempt = 2; attempt <= 4; attempt += 1) {
    waits.waits.at(-1)!.release()
    await waitFor(() => waits.waits.length === attempt)
    expect(streams).toBe(attempt)
    expect(deployments).toBe(1)
    expect(snapshots.connectionState()).toMatchObject({ kind: "reconnecting", reason: "backpressure" })
  }
  await supervisor.stop()
})

test("a link that comes up speaks once, and a refused deploy stays silent", async () => {
  const waits = controlledWait()
  let deployments = 0, linkUps = 0
  const client: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: inertRpc,
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const supervisor = createRemoteMachineSupervisor({ runtime,
    machine: {
      id: machineId,
      deployDaemon: async () => {
        deployments += 1
        if (deployments === 1) throw unavailable()
        return client
      },
    },
    snapshots: createSnapshotMerger({ local: empty }).machine(machineId, "dev-brian"),
    prepareSnapshot: async () => {},
    wait: waits.wait,
    onLinkUp: () => { linkUps += 1 },
  })

  await supervisor.connect()
  expect(deployments).toBe(1)
  expect(linkUps).toBe(0)
  await waitFor(() => waits.waits.length === 1)
  await expect(supervisor.connect()).resolves.toBe(client)
  expect(deployments).toBe(2)
  expect(linkUps).toBe(1)
  await supervisor.stop()
})

const streamingClient = (): DaemonChannelClient & { readonly opened: () => boolean } => {
  let opened = false
  return {
    opened: () => opened,
    ping: async () => false,
    openConversationStream: async () => { throw new Error("no conversation stream in this fixture") },
    rpc: inertRpc,
    view: async () => "",
    readSnapshots: async (handlers) => {
      opened = true
      handlers.onOpen({ daemonInstanceId: "daemon", streamId: "stream" })
      await handlers.onSnapshot(snapshot(1))
      await new Promise<void>((resolve) => handlers.signal?.addEventListener("abort", () => resolve(), { once: true }))
    },
  }
}

test("a deploy judged converge reads updating while it deploys and live once the new remote answers, without waiting for its stations to load again", async () => {
  const client = streamingClient()
  const deploying = Promise.withResolvers<void>()
  const merger = createSnapshotMerger({ local: empty })
  const snapshots = merger.machine(machineId, "dev-brian")
  snapshots.registerStation("workers", "Workers")
  snapshots.registerStation("pantry", "Pantry")
  const supervisor = createRemoteMachineSupervisor({ runtime,
    machine: {
      id: machineId,
      deployDaemon: async (converging) => {
        converging({ from: "0.0.1-alpha.85", to: "0.0.1-alpha.86" })
        await deploying.promise
        return client
      },
    },
    snapshots,
    prepareSnapshot: async () => {},
  })

  const connected = supervisor.connect()
  await waitFor(() => snapshots.connectionState().kind === "updating")
  expect(snapshots.connectionState()).toEqual({ kind: "updating", from: "0.0.1-alpha.85", to: "0.0.1-alpha.86", loading: null })
  expect(merger.current().stations.map(({ frame }) => frame?.detail)).toEqual(["dev-brian · updating to alpha.86", "dev-brian · updating to alpha.86"])

  deploying.resolve()
  await expect(connected).resolves.toBe(client)
  await waitFor(() => snapshots.connectionState().kind === "connected")
  expect(merger.current().stations.map(({ frame }) => frame)).toEqual([null, null])
  await supervisor.stop()
})

test("an updated machine counts the stations it is still building while its live stations and calls go through, and reads connected once all are built", async () => {
  const built = Promise.withResolvers<void>()
  const building = { kind: "building", detail: "Building this station; it goes live when its build finishes." } as const
  const row = (id: string, frame: WireSnapshot["stations"][number]["frame"]) => ({ id, title: id, updatedRevision: 1, draw: null, childRoles: [], view: null, sessions: [], frame })
  const client: DaemonChannelClient = {
    ...streamingClient(),
    ping: async () => true,
    readSnapshots: async (handlers) => {
      handlers.onOpen({ daemonInstanceId: "daemon", streamId: "stream" })
      await handlers.onSnapshot({ revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [row("workers", null), row("pantry", building)] })
      await built.promise
      await handlers.onSnapshot({ revision: 2, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [row("workers", null), row("pantry", null)] })
      await new Promise<void>((resolve) => handlers.signal?.addEventListener("abort", () => resolve(), { once: true }))
    },
  }
  const merger = createSnapshotMerger({ local: empty })
  const snapshots = merger.machine(machineId, "dev-brian")
  snapshots.registerStation("workers", "workers")
  snapshots.registerStation("pantry", "pantry")
  const supervisor = createRemoteMachineSupervisor({ runtime,
    machine: {
      id: machineId,
      deployDaemon: async (converging) => {
        converging({ from: "0.0.1-alpha.85", to: "0.0.1-alpha.86" })
        return client
      },
    },
    snapshots,
    prepareSnapshot: async () => {},
  })

  await supervisor.connect()
  await waitFor(() => { const state = snapshots.connectionState(); return state.kind === "updating" && state.loading !== null })
  expect(snapshots.connectionState()).toEqual({ kind: "updating", from: "0.0.1-alpha.85", to: "0.0.1-alpha.86", loading: { activated: 1, of: 2 } })
  expect(supervisor.updatingTo()).toBeNull()
  expect(merger.current().stations.map(({ id, frame }) => [id, frame])).toEqual([
    ["workers", null],
    ["pantry", { kind: "provisioning", detail: "dev-brian · alpha.86 · loading 1 of 2 stations" }],
  ])

  built.resolve()
  await waitFor(() => snapshots.connectionState().kind === "connected")
  expect(merger.current().stations.map(({ frame }) => frame)).toEqual([null, null])
  await supervisor.stop()
})

test("adopting a machine already on this build never says updating", async () => {
  const client = streamingClient()
  const merger = createSnapshotMerger({ local: empty })
  const snapshots = merger.machine(machineId, "dev-brian")
  snapshots.registerStation("workers", "Workers")
  const details: string[] = []
  merger.subscribe((current) => { for (const station of current.stations) if (station.frame !== null) details.push(station.frame.detail) })
  const supervisor = createRemoteMachineSupervisor({ runtime,
    machine: { id: machineId, deployDaemon: async () => client },
    snapshots,
    prepareSnapshot: async () => {},
  })

  await supervisor.connect()
  await waitFor(() => client.opened())
  expect(snapshots.connectionState()).toEqual({ kind: "connected" })
  expect(details.some((detail) => detail.includes("updating"))).toBe(false)
  await supervisor.stop()
})

test("a deploy that fails mid-update drops the updating words for the failure", async () => {
  const waits = controlledWait()
  const snapshots = createSnapshotMerger({ local: empty }).machine(machineId, "dev-brian")
  const supervisor = createRemoteMachineSupervisor({ runtime,
    machine: {
      id: machineId,
      deployDaemon: async (converging) => {
        converging({ from: "0.0.1-alpha.85", to: "0.0.1-alpha.86" })
        throw new MachineUnavailable({ machineId, reason: "slow-proxy" })
      },
    },
    snapshots,
    prepareSnapshot: async () => {},
    wait: waits.wait,
  })

  await supervisor.connect()
  expect(snapshots.connectionState()).toEqual({ kind: "reconnect-failed", attempt: 1, reason: "slow-proxy" })
  await supervisor.stop()
})

const convergingDeploy = (client: DaemonChannelClient) => async (converging: (convergence: { from: string; to: string }) => void) => {
  converging({ from: "0.0.1-alpha.85", to: "0.0.1-alpha.86" })
  return client
}

test("an update that lands and then loses its stream shows the failure, not the updating words", async () => {
  const waits = controlledWait()
  let reads = 0
  const client: DaemonChannelClient = {
    openConversationStream: async () => { throw new Error("no conversation stream in this fixture") },
    rpc: inertRpc,
    view: async () => "",
    ping: async () => true,
    readSnapshots: async () => {
      reads += 1
      throw new MachineUnavailable({ machineId, reason: "slow-proxy" })
    },
  }
  const merger = createSnapshotMerger({ local: empty })
  const snapshots = merger.machine(machineId, "dev-brian")
  snapshots.registerStation("workers", "Workers")
  const supervisor = createRemoteMachineSupervisor({ runtime,
    machine: { id: machineId, deployDaemon: convergingDeploy(client) },
    snapshots,
    prepareSnapshot: async () => {},
    wait: waits.wait,
  })

  await supervisor.connect()
  await waitFor(() => reads === 1 && waits.waits.length === 1)
  expect(snapshots.connectionState()).toEqual({ kind: "reconnect-failed", attempt: 1, reason: "slow-proxy" })
  expect(merger.current().stations[0]?.frame?.detail).not.toContain("updating")
  await supervisor.stop()
})

test("an update whose stream parks on a cleanup failure stops saying updating", async () => {
  const cleanup = new DaemonStreamCleanupError("the stream could not be cleaned up")
  const client: DaemonChannelClient = {
    openConversationStream: async () => { throw new Error("no conversation stream in this fixture") },
    rpc: inertRpc,
    view: async () => "",
    ping: async () => true,
    readSnapshots: async () => { throw cleanup },
  }
  const snapshots = createSnapshotMerger({ local: empty }).machine(machineId, "dev-brian")
  const supervisor = createRemoteMachineSupervisor({ runtime,
    machine: { id: machineId, deployDaemon: convergingDeploy(client) },
    snapshots,
    prepareSnapshot: async () => {},
  })

  await supervisor.connect()
  await waitFor(() => snapshots.connectionState().kind !== "updating")
  expect(snapshots.connectionState().kind).toBe("reconnecting")
  await expect(supervisor.stop()).rejects.toBe(cleanup)
})

test("a redeploy of the supervisor's own that converges again does not wait for stations that already loaded", async () => {
  const waits = controlledWait()
  let deployments = 0
  let reads = 0
  const client: DaemonChannelClient = {
    openConversationStream: async () => { throw new Error("no conversation stream in this fixture") },
    rpc: inertRpc,
    view: async () => "",
    ping: async () => true,
    readSnapshots: async (handlers) => {
      reads += 1
      if (reads >= 2 && reads <= 4) throw unavailable()
      handlers.onOpen({ daemonInstanceId: "daemon", streamId: `stream-${reads}` })
      await handlers.onSnapshot(snapshot(reads))
      if (reads === 1) return
      await new Promise<void>((resolve) => handlers.signal?.addEventListener("abort", () => resolve(), { once: true }))
    },
  }
  const states: string[] = []
  const snapshots = createSnapshotMerger({ local: empty }).machine(machineId, "dev-brian")
  const supervisor = createRemoteMachineSupervisor({ runtime,
    machine: {
      id: machineId,
      deployDaemon: async (converging) => {
        deployments += 1
        if (deployments === 2) converging({ from: "0.0.1-alpha.87", to: "0.0.1-alpha.86" })
        return client
      },
    },
    snapshots: { ...snapshots, setState: (state) => { states.push(typeof state === "string" ? state : state.kind); snapshots.setState(state) } },
    prepareSnapshot: async () => {},
    wait: waits.wait,
  })

  await supervisor.connect()
  for (let turn = 0; turn < 50 && !(deployments === 2 && reads === 5 && snapshots.connectionState().kind === "connected"); turn += 1) {
    await Bun.sleep(0)
    waits.waits.shift()?.release()
  }
  expect(deployments).toBe(2)
  expect(states).toContain("updating")
  expect(snapshots.connectionState()).toEqual({ kind: "connected" })
  await supervisor.stop()
})

test("a landed update waits for the new remote's first snapshot before it reads live", async () => {
  type Handlers = Parameters<DaemonChannelClient["readSnapshots"]>[0]
  let handlers: Handlers | undefined
  const client: DaemonChannelClient = {
    openConversationStream: async () => { throw new Error("no conversation stream in this fixture") },
    rpc: inertRpc,
    view: async () => "",
    ping: async () => true,
    readSnapshots: async (next) => {
      handlers = next
      next.onOpen({ daemonInstanceId: "daemon", streamId: "stream" })
      await new Promise<void>((resolve) => next.signal?.addEventListener("abort", () => resolve(), { once: true }))
    },
  }
  const snapshots = createSnapshotMerger({ local: empty }).machine(machineId, "dev-brian")
  const supervisor = createRemoteMachineSupervisor({ runtime,
    machine: { id: machineId, deployDaemon: convergingDeploy(client) },
    snapshots,
    prepareSnapshot: async () => {},
  })

  await supervisor.connect()
  await waitFor(() => handlers !== undefined)
  expect(snapshots.connectionState()).toEqual({ kind: "updating", from: "0.0.1-alpha.85", to: "0.0.1-alpha.86", loading: null })
  await handlers!.onSnapshot(snapshot(2))
  expect(snapshots.connectionState()).toEqual({ kind: "connected" })
  await supervisor.stop()
})

test("a probe during an update keeps the updating words, and a probe the link does not answer after the update reads reconnecting", async () => {
  const waits = controlledWait()
  const client = streamingClient()
  const deploying = Promise.withResolvers<void>()
  const snapshots = createSnapshotMerger({ local: empty }).machine(machineId, "dev-brian")
  const supervisor = createRemoteMachineSupervisor({ runtime,
    machine: {
      id: machineId,
      deployDaemon: async (converging) => {
        converging({ from: "0.0.1-alpha.85", to: "0.0.1-alpha.86" })
        await deploying.promise
        return client
      },
    },
    snapshots,
    prepareSnapshot: async () => {},
    wait: waits.wait,
  })

  const connected = supervisor.connect()
  await waitFor(() => snapshots.connectionState().kind === "updating")
  supervisor.probe()
  expect(snapshots.connectionState()).toEqual({ kind: "updating", from: "0.0.1-alpha.85", to: "0.0.1-alpha.86", loading: null })
  deploying.resolve()
  await connected
  await waitFor(() => snapshots.connectionState().kind === "connected")
  supervisor.probe()
  await waitFor(() => waits.waits.length === 1)
  waits.waits[0]!.release()
  await waitFor(() => waits.waits.length === 2)
  waits.waits[1]!.release()
  await waitFor(() => snapshots.connectionState().kind === "reconnecting")
  await supervisor.stop()
})

test("an update whose stream closes before it opens, for the reason that last failed it, stops saying updating", async () => {
  const waits = controlledWait()
  let deployments = 0
  const client: DaemonChannelClient = {
    openConversationStream: async () => { throw new Error("no conversation stream in this fixture") },
    rpc: inertRpc,
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ onClosed }) => { onClosed() },
  }
  const snapshots = createSnapshotMerger({ local: empty }).machine(machineId, "dev-brian")
  const supervisor = createRemoteMachineSupervisor({ runtime,
    machine: {
      id: machineId,
      deployDaemon: async (converging) => {
        deployments += 1
        if (deployments === 1) throw unavailable()
        converging({ from: "0.0.1-alpha.85", to: "0.0.1-alpha.86" })
        return client
      },
    },
    snapshots,
    prepareSnapshot: async () => {},
    wait: waits.wait,
  })

  await supervisor.connect()
  await waitFor(() => waits.waits.length === 1)
  waits.waits[0]!.release()
  await waitFor(() => deployments === 2 && waits.waits.length === 2)
  expect(snapshots.connectionState().kind).not.toBe("updating")
  await supervisor.stop()
})

const pingingClient = (ping: () => Promise<boolean>) => {
  let reads = 0
  const client: DaemonChannelClient = {
    openConversationStream: async () => { throw new Error("no conversation stream in this fixture") },
    rpc: async () => { throw new MachineUnavailable({ machineId, reason: "deadline" }) },
    view: async () => "",
    ping,
    readSnapshots: async (handlers) => {
      reads += 1
      handlers.onOpen({ daemonInstanceId: "daemon", streamId: `stream-${String(reads)}` })
      await handlers.onSnapshot(snapshot(1))
      await new Promise<void>((resolve) => handlers.signal?.addEventListener("abort", () => resolve(), { once: true }))
    },
  }
  return { client, reads: () => reads }
}

test("a request that times out while the snapshot stream is open leaves the machine connected once its link answers a probe", async () => {
  let pings = 0
  const { client, reads } = pingingClient(async () => { pings += 1; return true })
  const snapshots = createSnapshotMerger({ local: empty }).machine(machineId, "dev-brian")
  const states: string[] = []
  const supervisor = createRemoteMachineSupervisor({ runtime,
    machine: { id: machineId, deployDaemon: async () => client },
    snapshots: { ...snapshots, setState: (state) => { states.push(typeof state === "string" ? state : state.kind); snapshots.setState(state) } },
    prepareSnapshot: async () => {},
  })

  await supervisor.connect()
  await waitFor(() => snapshots.connectionState().kind === "connected")
  const generation = supervisor.linkGeneration()
  await client.rpc("host.sync", {}).catch(() => supervisor.probe())
  await waitFor(() => pings === 1)
  await Bun.sleep(0)
  expect(snapshots.connectionState()).toEqual({ kind: "connected" })
  expect(states).not.toContain("reconnecting")
  expect(supervisor.linkGeneration()).toBe(generation)
  expect(reads()).toBe(1)
  await supervisor.stop()
})

test("pings the link misses across a window longer than a request deadline close and redial the snapshot stream, which reads reconnecting and then connected", async () => {
  const waits = controlledWait()
  let pings = 0
  const { client, reads } = pingingClient(async () => { pings += 1; return false })
  const snapshots = createSnapshotMerger({ local: empty }).machine(machineId, "dev-brian")
  const states: string[] = []
  const supervisor = createRemoteMachineSupervisor({ runtime,
    machine: { id: machineId, deployDaemon: async () => client },
    snapshots: { ...snapshots, setState: (state) => { states.push(typeof state === "string" ? state : state.kind); snapshots.setState(state) } },
    prepareSnapshot: async () => {},
    wait: waits.wait,
  })

  await supervisor.connect()
  await waitFor(() => snapshots.connectionState().kind === "connected")
  const generation = supervisor.linkGeneration()
  supervisor.probe()
  await waitFor(() => waits.waits.length === 1)
  expect(waits.waits[0]!.milliseconds).toBe(15_000)
  waits.waits[0]!.release()
  await waitFor(() => waits.waits.length === 2)
  expect(snapshots.connectionState()).toEqual({ kind: "connected" })
  waits.waits[1]!.release()
  await waitFor(() => snapshots.connectionState().kind === "reconnecting")
  await waitFor(() => waits.waits.length === 3)
  waits.waits[2]!.release()
  await waitFor(() => reads() === 2 && snapshots.connectionState().kind === "connected")
  expect(pings).toBe(3)
  expect(supervisor.linkGeneration()).toBe(generation + 1)
  await supervisor.stop()
})

test("a request deadline followed by one missed ping and a ping that answers within the window keeps the stream open", async () => {
  const waits = controlledWait()
  const answers = [false, true]
  let pings = 0
  const { client, reads } = pingingClient(async () => answers[pings++] ?? true)
  const snapshots = createSnapshotMerger({ local: empty }).machine(machineId, "dev-brian")
  const states: string[] = []
  const supervisor = createRemoteMachineSupervisor({ runtime,
    machine: { id: machineId, deployDaemon: async () => client },
    snapshots: { ...snapshots, setState: (state) => { states.push(typeof state === "string" ? state : state.kind); snapshots.setState(state) } },
    prepareSnapshot: async () => {},
    wait: waits.wait,
  })

  await supervisor.connect()
  await waitFor(() => snapshots.connectionState().kind === "connected")
  const generation = supervisor.linkGeneration()
  await client.rpc("host.sync", {}).catch(() => supervisor.probe())
  await waitFor(() => waits.waits.length === 1)
  waits.waits[0]!.release()
  await waitFor(() => pings === 2)
  await Bun.sleep(0)
  expect(snapshots.connectionState()).toEqual({ kind: "connected" })
  expect(states).not.toContain("reconnecting")
  expect(supervisor.linkGeneration()).toBe(generation)
  expect(reads()).toBe(1)
  await supervisor.stop()
})

test("many request timeouts at once send the link one probe", async () => {
  let pings = 0
  const answer = Promise.withResolvers<boolean>()
  const { client } = pingingClient(async () => { pings += 1; return await answer.promise })
  const snapshots = createSnapshotMerger({ local: empty }).machine(machineId, "dev-brian")
  const supervisor = createRemoteMachineSupervisor({ runtime,
    machine: { id: machineId, deployDaemon: async () => client },
    snapshots,
    now: () => 0,
    prepareSnapshot: async () => {},
  })

  await supervisor.connect()
  await waitFor(() => snapshots.connectionState().kind === "connected")
  await Promise.all(Array.from({ length: 8 }, () => client.rpc("host.sync", {}).catch(() => supervisor.probe())))
  answer.resolve(true)
  await Bun.sleep(0)
  supervisor.probe()
  expect(pings).toBe(1)
  expect(snapshots.connectionState()).toEqual({ kind: "connected" })
  await supervisor.stop()
})

const hangingAttemptWorld = (input: {
  readonly attempt: (signal: AbortSignal, attempt: number) => Promise<DaemonChannelClient>
}) => {
  const retryWaits = controlledWait()
  const boundWaits = controlledWait()
  const lines: string[] = []
  let attempts = 0
  const merger = createSnapshotMerger({ local: empty })
  const snapshots = merger.machine(machineId, "dev-brian")
  snapshots.registerStation("workers", "Workers")
  const supervisor = createRemoteMachineSupervisor({ runtime,
    machine: {
      id: machineId,
      deployDaemon: (_converging, signal) => {
        attempts += 1
        return input.attempt(signal, attempts)
      },
    },
    snapshots,
    prepareSnapshot: async () => undefined,
    wait: retryWaits.wait,
    attemptWait: boundWaits.wait,
    report: (message, detail) => { lines.push(`${String(message)} ${detail === undefined ? "" : String(detail)}`) },
  })
  return { supervisor, retryWaits, boundWaits, lines, attempts: () => attempts }
}

const openableClient = (onOpen?: (open: () => void) => void): DaemonChannelClient => ({
  openConversationStream: async () => {
    throw new Error("no conversation stream in this fixture")
  },
  rpc: inertRpc,
  view: async () => "",
  ping: async () => true,
  readSnapshots: async ({ signal, onOpen: open }) => {
    onOpen?.(() => open({ daemonInstanceId: "daemon", streamId: "stream" }))
    await new Promise<void>((resolve) => signal?.addEventListener("abort", () => resolve(), { once: true }))
  },
})

const untilAborted = (signal: AbortSignal): Promise<DaemonChannelClient> =>
  new Promise<DaemonChannelClient>((_resolve, reject) => {
    signal.addEventListener("abort", () => reject(unavailable()), { once: true })
  })

test("an attempt that never settles is cancelled at its bound, logged with its phase, and the next attempt starts after the backoff", async () => {
  const seenSignals: AbortSignal[] = []
  const world = hangingAttemptWorld({
    attempt: (signal, attempt) => {
      seenSignals.push(signal)
      return attempt === 1 ? new Promise<DaemonChannelClient>(() => {}) : untilAborted(signal)
    },
  })
  const connecting = world.supervisor.connect()

  await waitFor(() => world.boundWaits.waits.length === 1)
  expect(world.boundWaits.waits[0]!.milliseconds).toBe(DEPLOY_ATTEMPT_BOUND_MS)
  expect(world.attempts()).toBe(1)

  world.boundWaits.waits[0]!.release()

  await expect(connecting).resolves.toBeUndefined()
  expect(seenSignals[0]!.aborted).toBe(true)
  expect(world.lines.some((line) => line.includes("attempt 1") && line.includes("deploying") && line.includes("no answer within 900 s"))).toBe(true)
  await waitFor(() => world.retryWaits.waits.length === 1)
  expect(world.attempts()).toBe(1)

  world.retryWaits.waits[0]!.release()
  await waitFor(() => world.attempts() === 2)
  await world.supervisor.stop()
})

test("a re-arm during a hung attempt cancels it, starts a new attempt at once with no backoff, and logs the connected outcome", async () => {
  let open: (() => void) | undefined
  const client = openableClient((opening) => { open = opening })
  const seenSignals: AbortSignal[] = []
  const world = hangingAttemptWorld({
    attempt: (signal, attempt) => {
      seenSignals.push(signal)
      return attempt === 1 ? new Promise<DaemonChannelClient>(() => {}) : Promise.resolve(client)
    },
  })
  void world.supervisor.connect()
  await waitFor(() => world.attempts() === 1)

  world.supervisor.rearm()

  await waitFor(() => world.attempts() === 2)
  expect(seenSignals[0]!.aborted).toBe(true)
  expect(world.retryWaits.waits).toHaveLength(0)
  expect(world.lines.some((line) => line.includes("deploying") && line.includes("re-armed"))).toBe(true)

  await waitFor(() => open !== undefined)
  open!()
  expect(world.lines.some((line) => line.includes("connected"))).toBe(true)
  await world.supervisor.stop()
})

test("a re-arm during a stream that never opens cancels it and tries again at once", async () => {
  const signals: AbortSignal[] = []
  const client: DaemonChannelClient = {
    ...openableClient(),
    readSnapshots: async ({ signal }) => {
      signals.push(signal!)
      if (signals.length === 1) await new Promise<void>(() => {})
      await new Promise<void>((resolve) => signal?.addEventListener("abort", () => resolve(), { once: true }))
    },
  }
  const world = hangingAttemptWorld({ attempt: async () => client })
  await world.supervisor.connect()
  await waitFor(() => signals.length === 1)

  world.supervisor.rearm()

  await waitFor(() => signals.length === 2)
  expect(signals[0]!.aborted).toBe(true)
  expect(world.lines.some((line) => line.includes("opening the snapshot stream") && line.includes("re-armed"))).toBe(true)
  await world.supervisor.stop()
})

test("a stream that never opens is bounded, and one that opened is no longer bounded", async () => {
  let openNow: (() => void) | undefined
  let opens = 0
  const client = openableClient((open) => {
    opens += 1
    if (opens === 2) openNow = open
  })
  const world = hangingAttemptWorld({ attempt: async () => client })
  await world.supervisor.connect()
  await waitFor(() => world.boundWaits.waits.length === 2)
  expect(world.boundWaits.waits[1]!.milliseconds).toBe(STREAM_OPEN_BOUND_MS)

  world.boundWaits.waits[1]!.release()

  await waitFor(() => world.retryWaits.waits.length === 1)
  expect(world.lines.some((line) => line.includes("opening the snapshot stream") && line.includes("no answer within 120 s"))).toBe(true)
  world.retryWaits.waits[0]!.release()
  await waitFor(() => openNow !== undefined)
  openNow!()
  await waitFor(() => world.boundWaits.waits.at(-1)!.signal.aborted)
  await world.supervisor.stop()
})

test("while disconnected every attempt logs one line with its phase and reason, though the failure repeats", async () => {
  const world = hangingAttemptWorld({
    attempt: async () => {
      throw new MachineUnavailable({ machineId, cause: new Error("the proof was refused: DropInPaths=/run/x") })
    },
  })
  await world.supervisor.connect()
  await waitFor(() => world.retryWaits.waits.length === 1)
  world.retryWaits.waits[0]!.release()
  await waitFor(() => world.retryWaits.waits.length === 2)

  const attemptLines = world.lines.filter((line) => line.includes("deploying") && line.includes("DropInPaths=/run/x"))
  expect(attemptLines).toHaveLength(2)
  expect(attemptLines[0]).toContain("attempt 1")
  expect(attemptLines[1]).toContain("attempt 2")
  await world.supervisor.stop()
})

test("a signed-out machine still waits for a re-arm, and its re-arm starts an attempt", async () => {
  const world = hangingAttemptWorld({
    attempt: async () => {
      throw new MachineUnavailable({ machineId, reason: "auth-required" })
    },
  })
  await world.supervisor.connect()
  await Bun.sleep(0)
  await Bun.sleep(0)
  expect(world.attempts()).toBe(1)
  expect(world.retryWaits.waits).toHaveLength(0)

  world.supervisor.rearm()

  await waitFor(() => world.attempts() === 2)
  await world.supervisor.stop()
})

test("a re-arm of a connected machine logs that it is already connected", async () => {
  let open: (() => void) | undefined
  const world = hangingAttemptWorld({ attempt: async () => openableClient((opening) => { open = opening }) })
  await world.supervisor.connect()
  await waitFor(() => open !== undefined)
  open!()

  world.supervisor.rearm()

  expect(world.lines.some((line) => line.includes("already connected"))).toBe(true)
  expect(world.attempts()).toBe(1)
  await world.supervisor.stop()
})

test("a deploy refused by the service proof leaves a status that names the cause, until it connects", async () => {
  const waits = controlledWait()
  let refuse = true
  const client: DaemonChannelClient = {
    openConversationStream: async () => { throw new Error("no conversation stream in this fixture") },
    rpc: inertRpc,
    view: async () => "",
    ping: async () => true,
    readSnapshots: async (handlers) => {
      handlers.onOpen({ daemonInstanceId: "daemon", streamId: "stream-1" })
      await handlers.onSnapshot(snapshot(1))
      await new Promise<void>((resolve) => handlers.signal?.addEventListener("abort", () => resolve(), { once: true }))
    },
  }
  const merger = createSnapshotMerger({ local: empty })
  const snapshots = merger.machine(machineId, "dev-brian")
  snapshots.registerStation("workers", "Workers")
  const supervisor = createRemoteMachineSupervisor({ runtime,
    machine: {
      id: machineId,
      deployDaemon: async () => {
        if (!refuse) return client
        throw new MachineUnavailable({ machineId, cause: new RemoteUserServiceProofFailure("DropInPaths=/run/x/50-CPUWeight.conf", ["50-CPUWeight.conf"]) })
      },
    },
    snapshots,
    prepareSnapshot: async () => {},
    wait: waits.wait,
    now: () => 0,
    graceMs: 1_000,
  })

  await supervisor.connect()
  await waitFor(() => waits.waits.length === 1)

  expect(snapshots.connectionState()).toMatchObject({ kind: "reconnect-failed", cause: "its Tend service has settings this build doesn't recognise (50-CPUWeight.conf)" })
  expect(merger.current().stations[0]?.frame?.detail).toBe(
    'The machine "brian@dev.internal" is unreachable. Reconnect attempt 1 failed: its Tend service has settings this build doesn\'t recognise (50-CPUWeight.conf).',
  )
  expect(supervisor.unreachableCause()).toBe("its Tend service has settings this build doesn't recognise (50-CPUWeight.conf)")
  expect(new MachineUnavailable({ machineId, said: supervisor.unreachableCause()! }).message).toBe(
    'The machine "brian@dev.internal" is unreachable: its Tend service has settings this build doesn\'t recognise (50-CPUWeight.conf).',
  )

  refuse = false
  waits.waits[0]!.release()
  await waitFor(() => snapshots.connectionState().kind === "connected")
  expect(supervisor.unreachableCause()).toBeUndefined()
  await supervisor.stop()
})
