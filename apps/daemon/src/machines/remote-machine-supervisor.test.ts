import { expect, test } from "bun:test"

import {
  DaemonStreamCleanupError,
  type DaemonChannelClient,
} from "../transport/daemon-channel-client"
import type { RemoteMachineHandle } from "./remote-contexts"
import { createRemoteMachineSupervisor } from "./remote-machine-supervisor"
import { createSnapshotMerger, type SnapshotSource } from "../state/snapshot-merge"
import type { WireSnapshot } from "../state/state-document"
import { MachineUnavailable } from "./machine-failures"

const machineId = "brian@dev.internal"
const unavailable = (): Error =>
  new MachineUnavailable({ machineId })

const empty: SnapshotSource = {
  current: () => ({ revision: 0, contexts: [] }),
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
  contexts: [
    {
      id: "workers",
      title: "Workers",
      updatedRevision: revision,
      draw: { revision },
      view: null,
      pendingVersion: null,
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
  snapshots.registerContext("workers", "Workers")
  const supervisor = createRemoteMachineSupervisor({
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
  expect(merger.current().contexts[0]?.frame?.kind).toBe("provisioning")

  handlers!.onOpen({ daemonInstanceId: "daemon", streamId: "stream" })
  expect(merger.current().contexts[0]?.frame?.kind).toBe("provisioning")
  await handlers!.onSnapshot(snapshot())

  expect(preparation).toEqual(["prepared-1"])
  expect(merger.current().contexts[0]?.frame).toBeNull()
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
    readSnapshots: async ({ signal }) => {
      streamAttempts += 1
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const merger = createSnapshotMerger({ local: empty })
  const snapshots = merger.machine(machineId, "dev-brian")
  snapshots.registerContext("workers", "Workers")
  const supervisor = createRemoteMachineSupervisor({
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
  expect(merger.current().contexts[0]?.frame?.kind).toBe("reconnecting")
  await waitFor(() => waits.waits.length === 1)
  expect(waits.waits[0]?.milliseconds).toBe(100)

  waits.waits[0]!.release()
  await waitFor(() => streamAttempts === 1)
  expect(deployments).toBe(2)
  expect(supervisor.currentClient()).toBe(client)
  expect(merger.current().contexts[0]?.frame?.kind).toBe("reconnecting")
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
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const supervisor = createRemoteMachineSupervisor({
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
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const supervisor = createRemoteMachineSupervisor({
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
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const supervisor = createRemoteMachineSupervisor({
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
  await waitFor(() => supervisor.currentClient() === client)
  expect(deployments).toBe(2)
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
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const supervisor = createRemoteMachineSupervisor({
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
  const supervisor = createRemoteMachineSupervisor({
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

test("unavailable convergence uses the bounded retry schedule", async () => {
  const waits = controlledWait()
  let deployments = 0
  const supervisor = createRemoteMachineSupervisor({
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
  const supervisor = createRemoteMachineSupervisor({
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
    readSnapshots: async ({ signal }) => {
      streamStarted()
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
      throw cleanup
    },
  }
  const supervisor = createRemoteMachineSupervisor({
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
