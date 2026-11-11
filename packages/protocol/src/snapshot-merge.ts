
import { cloneBoards } from "../../boards/src/board-geometry"
import { cloneBoardViewers } from "../../boards/src/board-hands"
import {
  sameVisibleStation,
  type FrameCondition,
  type WireStation,
  type WireMachinePin,
  type WireMachineUpdate,
  type WireSession,
  type WireSnapshot,
  cloneStationDefaults,
  cloneComposer,
} from "./board-snapshot"
import { sameComposer } from "./board-snapshot"
import { cloneGarden, cloneHomeGarden, HOME_MACHINE, nestGardens, sameGardens, sameHomeGarden, type WireGarden, type WireHomeGarden } from "./garden-tree"
import { duplicateStationMessage } from "./board-snapshot"
import { FRAME_KINDS } from "./wire-vocabulary"
import { describeBuildSkew, type BuildSkew } from "./build-version"
import type { CarryApplyFrameKind, CarryFrameKind, FrameKind } from "./wire-vocabulary"
import {
  describeConnectionState,
  isDisconnectedState,
  type ConnectionState,
} from "./connection-state"
import { sameOutOfReach, type MachineOutOfReach, type WireMachineOutOfReach } from "./machine-reach"

export type SnapshotSource = {
  current(): WireSnapshot
  subscribe(subscriber: (snapshot: WireSnapshot) => void): () => void
}

export type RemoteSnapshotStream = {
  publish(snapshot: WireSnapshot): void
}

export type MachineSettling = { readonly kind: "settling"; readonly from: string; readonly to: string }

export const standingOfUpdate = ({ phase, from, to }: WireMachineUpdate): ConnectionState | MachineSettling =>
  phase === "settling" ? { kind: "settling", from, to } : { kind: "updating", from, to, loading: null }

export type RemoteSnapshotMachine = {
  registerStation(stationId: string, title: string): void
  unregisterStation(stationId: string): void
  suspendStation(stationId: string): void
  setCondition(
    stationId: string,
    kind: "duplicate-id" | "reload-failing" | CarryFrameKind | CarryApplyFrameKind,
    detail: string | null,
  ): void
  setState(state: "provisioning" | "ready" | "reconnecting" | ConnectionState | MachineSettling): void
  connectionState(): ConnectionState
  setSkew(skew: BuildSkew | null): void
  setOutOfReach(standing: MachineOutOfReach | null): void
  referencedViewFingerprints(stationId: string): readonly string[]
  beginStream(daemonInstanceId: string, streamId: string): RemoteSnapshotStream
  restore(snapshot: WireSnapshot): void
}

export type MachinePinSink = {
  declareMachines(machines: ReadonlyMap<string, string>): void
}

export type SnapshotMerger = SnapshotSource & MachinePinSink & {
  machine(machineId: string, label: string, options?: { readonly ownsSnapshot?: boolean }): RemoteSnapshotMachine
  forgetMachine(machineId: string): void
  setStationCollision(
    stationId: string,
    detail: string | null,
    frozenMachineId?: string,
  ): void
  stationIsAmbiguous(stationId: string): boolean
  updatingMachines(): WireMachineUpdate[]
  machinesOutOfReach(): WireMachineOutOfReach[]
  sessionIsAmbiguous(sessionId: string): boolean
  machineForStation(stationId: string): string | undefined
  machineForSession(sessionId: string): string | undefined
  liveSessions(stationId: string, machineId: string): number
  stop(): void
}

type MachineState = {
  readonly id: string
  readonly ownsSnapshot: boolean
  label: string
  state: "provisioning" | "ready" | "reconnecting" | "updating" | "settling"
  connection: ConnectionState
  skew: BuildSkew | null
  outOfReach: MachineOutOfReach | null
  readonly declarations: Map<string, string>
  readonly conditions: Map<string, Map<FrameKind, string>>
  readonly suspended: Set<string>
  snapshot?: WireSnapshot
  generation: number
  latestRevision: number
  readonly observedDeclarations: Set<string>
  readonly observedSnapshotStations: Set<string>
}

const cloneConversation = (
  conversation: NonNullable<WireSession["conversation"]>,
): NonNullable<WireSession["conversation"]> => ({
  ...conversation,
  ...(conversation.boards === undefined
    ? {}
    : { boards: cloneBoards(conversation.boards) }),
  ...(conversation.boardViewers === undefined
    ? {}
    : { boardViewers: cloneBoardViewers(conversation.boardViewers) }),
})

const cloneStation = (station: WireStation): WireStation => ({
  ...station,
  ...(station.defaults === undefined
    ? {}
    : { defaults: cloneStationDefaults(station.defaults) }),
  view: station.view === null ? null : { ...station.view },
  ...(station.boards === undefined ? {} : { boards: cloneBoards(station.boards) }),
  sessions: station.sessions.map((session) => ({
    ...session,
    mail: { ...session.mail },
    card: { ...session.card },
    ...(session.conversation === undefined
      ? {}
      : { conversation: cloneConversation(session.conversation) }),
  })),
  frame: station.frame === null ? null : { ...station.frame },
})

const remintUpdatedStations = (
  previous: readonly WireStation[],
  next: readonly WireStation[],
  nextRevision: number,
  baselineStationIds: ReadonlySet<string>,
): WireStation[] => {
  const previousById = new Map(previous.map((station) => [station.id, station]))
  return next.map((station) => {
    const standing = previousById.get(station.id)
    return {
      ...station,
      updatedRevision:
        baselineStationIds.has(station.id)
          ? (standing?.updatedRevision ?? 0)
          : standing !== undefined &&
              sameVisibleStation(standing, station)
            ? standing.updatedRevision
            : nextRevision,
    }
  })
}

const sameStations = (
  left: readonly WireStation[],
  right: readonly WireStation[],
): boolean =>
  left.length === right.length &&
  left.every((station, index) => {
    const candidate = right[index]
    return (
      candidate !== undefined &&
      station.updatedRevision === candidate.updatedRevision &&
      sameVisibleStation(station, candidate)
    )
  })

const declares = (machine: MachineState, stationId: string): boolean =>
  machine.ownsSnapshot || machine.declarations.has(stationId)

const settleProgress = (state: MachineState): void => {
  if (state.state !== "settling" || state.connection.kind !== "updating") return
  const declared = (state.snapshot?.stations ?? []).filter((station) => declares(state, station.id))
  const building = declared.filter((station) => station.frame?.kind === "building").length
  if (building === 0) {
    state.state = "ready"
    state.connection = { kind: "connected" }
    return
  }
  const { from, to } = state.connection
  state.connection = { kind: "updating", from, to, loading: { activated: declared.length - building, of: declared.length } }
}

const sameConnection = (left: ConnectionState, right: ConnectionState): boolean =>
  JSON.stringify(left) === JSON.stringify(right)

const standingFrame = (
  existing: FrameCondition | null,
  machine: FrameCondition | null,
): FrameCondition | null => {
  if (existing === null) return machine
  if (machine === null) return existing
  return FRAME_KINDS.indexOf(existing.kind) <= FRAME_KINDS.indexOf(machine.kind)
    ? existing
    : machine
}

export const createSnapshotMerger = (options: {
  readonly local: SnapshotSource
}): SnapshotMerger => {
  let local = options.local.current()
  let revision = local.revision
  let current: WireSnapshot = {
    revision,
    homeGarden: cloneHomeGarden(local.homeGarden),
    gardens: local.gardens.map(cloneGarden),
    stations: local.stations.map(cloneStation),
    machinePins: [],
    ...(local.composer === undefined ? {} : { composer: cloneComposer(local.composer) }),
  }
  const machines = new Map<string, MachineState>()
  const updatingMachines = (): WireMachineUpdate[] => [...machines.values()].flatMap((machine): WireMachineUpdate[] => {
    if (machine.connection.kind !== "updating") return []
    const { from, to } = machine.connection
    return [{ machineId: machine.id, label: machine.label, from, to, phase: machine.state === "settling" ? "settling" : "updating" }]
  })
  let publishedUpdates: readonly WireMachineUpdate[] = []
  const machinesOutOfReach = (): WireMachineOutOfReach[] => [...machines.values()].flatMap((machine): WireMachineOutOfReach[] =>
    machine.outOfReach === null ? [] : [{ machineId: machine.id, label: machine.label, ...machine.outOfReach }])
  let publishedReach = "[]"
  const sameUpdate = (left: WireMachineUpdate, right: WireMachineUpdate): boolean =>
    left.machineId === right.machineId && left.label === right.label && left.from === right.from &&
    left.to === right.to && left.phase === right.phase
  const sameUpdates = (left: readonly WireMachineUpdate[], right: readonly WireMachineUpdate[]): boolean =>
    left.length === right.length && left.every((update, index) => sameUpdate(update, right[index]!))
  const declaredMachines = new Map<string, string>()
  const stationCollisions = new Map<
    string,
    {
      readonly detail: string
      readonly frozenMachineId?: string
      readonly frozen?: WireStation
    }
  >()
  const subscribers = new Set<(snapshot: WireSnapshot) => void>()
  let stopped = false

  const stationFrame = (machine: MachineState, own: FrameCondition | null): FrameCondition | null => {
    if (machine.state === "settling") {
      return own?.kind === "building"
        ? { kind: "provisioning", detail: describeConnectionState(machine.connection, machine.label) }
        : null
    }
    if (machine.state === "provisioning") {
      return {
        kind: "provisioning",
        detail: `Connecting to ${machine.label}…`,
      }
    }
    if (machine.state === "updating") {
      return {
        kind: "provisioning",
        detail: describeConnectionState(machine.connection, machine.label),
      }
    }
    if (machine.state === "reconnecting") {
      return {
        kind: "reconnecting",
        ...("reason" in machine.connection && machine.connection.reason !== undefined ? { reason: machine.connection.reason } : {}),
        detail:
          machine.skew === null
            ? describeConnectionState(machine.connection, `The machine "${machine.id}"`)
            : `${describeConnectionState(machine.connection, `The machine "${machine.id}"`)} ${describeBuildSkew({
                machineLabel: machine.label,
                ...machine.skew,
              })}`,
      }
    }
    return null
  }

  const stationsFor = (machine: MachineState): WireStation[] => {
    const byId = new Map(
      (machine.snapshot?.stations ?? []).map((station) => [station.id, station]),
    )
    const stations: WireStation[] = []
    for (const [stationId, title] of machine.declarations) {
      const remote = byId.get(stationId)
      const projected: WireStation =
        remote === undefined
          ? {
              id: stationId,
              title,
              updatedRevision: 0,
              draw: null,
              view: null,
              sessions: [],
              frame: null,
            }
          : cloneStation(remote)
      projected.frame = standingFrame(projected.frame, stationFrame(machine, projected.frame))
      for (const [kind, detail] of machine.conditions.get(stationId) ?? []) {
        projected.frame = standingFrame(projected.frame, { kind, detail })
      }
      stations.push(projected)
    }
    for (const remote of machine.snapshot?.stations ?? []) {
      if (machine.declarations.has(remote.id) || !speaksFor(machine, remote)) {
        continue
      }
      const projected = cloneStation(remote)
      if (machine.suspended.has(remote.id)) {
        projected.frame = {
          kind: "station-unavailable",
          detail: `The station "${remote.id}" is retained on ${machine.label}.`,
        }
      }
      projected.frame = standingFrame(projected.frame, stationFrame(machine, projected.frame))
      stations.push(projected)
    }
    return stations
  }

  const speaksFor = (machine: MachineState, remote: WireStation): boolean =>
    declares(machine, remote.id) ||
    remote.sessions.length > 0 ||
    (remote.ownerSessionId !== undefined &&
      (machine.snapshot?.stations ?? []).some((station) =>
        station.sessions.some((session) => session.id === remote.ownerSessionId),
      ))

  const isHistoricalSessionRecord = (
    machineId: string,
    station: WireStation,
  ): boolean => {
    if (machineId !== "local" && machines.get(machineId)?.suspended.has(station.id)) {
      return true
    }
    if (
      station.sessions.length === 0 ||
      station.frame?.kind !== "station-unavailable"
    ) {
      return false
    }
    if (machineId === "local") {
      return [...machines.values()].some((machine) =>
        machine.declarations.has(station.id),
      )
    }
    return false
  }

  const project = (): WireStation[] => {
    const localStations = local.stations.map(cloneStation)
    const remoteStations = [...machines.values()]
      .sort((left, right) => left.id.localeCompare(right.id))
      .flatMap((machine) =>
        stationsFor(machine).map((station) => ({
          machineId: machine.id,
          station,
        })),
      )
    const all = [
      ...localStations.map((station) => ({ machineId: "local", station })),
      ...remoteStations,
    ]
    const byId = new Map<string, typeof all>()
    for (const candidate of all) {
      byId.set(candidate.station.id, [
        ...(byId.get(candidate.station.id) ?? []),
        candidate,
      ])
    }
    const projected: WireStation[] = []
    const seen = new Set<string>()
    for (const { station } of all) {
      if (seen.has(station.id)) continue
      seen.add(station.id)
      const candidates = byId.get(station.id)!
      const collision = stationCollisions.get(station.id)
      const declaredCollision = stationMachines(station.id).size > 1
      if (collision === undefined && !declaredCollision) {
        const claimantSource =
          candidates.find(
            (candidate) =>
              !isHistoricalSessionRecord(candidate.machineId, candidate.station),
          ) ?? candidates[0]!
        const claimant = cloneStation(claimantSource.station)
        const sessionIds = new Set(
          claimant.sessions.map((session) => session.id),
        )
        for (const retained of candidates) {
          if (retained === claimantSource) continue
          for (const session of retained.station.sessions) {
            if (!sessionIds.has(session.id)) {
              sessionIds.add(session.id)
              claimant.sessions.push({
                ...session,
                mail: { ...session.mail },
                card: { ...session.card },
                ...(session.conversation === undefined
                  ? {}
                  : { conversation: cloneConversation(session.conversation) }),
              })
            }
          }
        }
        projected.push(claimant)
        continue
      }
      const claimant = cloneStation(
        collision?.frozen ??
          candidates.find((candidate) => candidate.station.sessions.length > 0)
            ?.station ??
          station,
      )
      claimant.frame = standingFrame(claimant.frame, {
        kind: "duplicate-id",
        detail: collision?.detail ?? duplicateStationMessage(station.id),
      })
      projected.push(claimant)
    }
    return projected
  }

  const homeGarden = (): WireHomeGarden =>
    (HOME_MACHINE === "local" ? local.homeGarden : machines.get(HOME_MACHINE)?.snapshot?.homeGarden) ?? local.homeGarden

  const mergedGardens = (stations: readonly WireStation[]): WireGarden[] => {
    const parents = new Map(stations.flatMap((station) => station.sessions.map((session) => [session.id, session.parentId ?? null] as const)))
    const remote = [...machines.values()]
      .sort((left, right) => left.id.localeCompare(right.id))
      .flatMap((machine) => machine.snapshot?.gardens ?? [])
    return nestGardens([...local.gardens, ...remote].flatMap(({ parent: _parent, ...garden }) => {
      const parentId = parents.get(garden.id)
      return parentId === undefined ? [] : [{ ...garden, parentId }]
    }))
  }

  const stationMachines = (stationId: string): Set<string> => {
    const owners = new Set<string>()
    if (
      local.stations.some(
        (station) =>
          station.id === stationId &&
          !isHistoricalSessionRecord("local", station),
      )
    ) {
      owners.add("local")
    }
    for (const machine of machines.values()) {
      if (
        machine.declarations.has(stationId) ||
        machine.snapshot?.stations.some(
          (station) =>
            station.id === stationId &&
            speaksFor(machine, station) &&
            !isHistoricalSessionRecord(machine.id, station),
        )
      ) {
        owners.add(machine.id)
      }
    }
    return owners
  }

  const sessionMachines = (sessionId: string): Set<string> => {
    const owners = new Set<string>()
    if (
      local.stations.some((station) =>
        station.sessions.some((session) => session.id === sessionId),
      )
    ) {
      owners.add("local")
    }
    for (const machine of machines.values()) {
      if (
        machine.snapshot?.stations.some((station) =>
          station.sessions.some((session) => session.id === sessionId),
        )
      ) {
        owners.add(machine.id)
      }
    }
    return owners
  }

  const sessionStations = (sessionId: string): Set<string> => {
    const owners = new Set<string>()
    for (const station of local.stations) {
      if (station.sessions.some((session) => session.id === sessionId)) {
        owners.add(station.id)
      }
    }
    for (const machine of machines.values()) {
      for (const station of machine.snapshot?.stations ?? []) {
        if (station.sessions.some((session) => session.id === sessionId)) {
          owners.add(station.id)
        }
      }
    }
    return owners
  }

  const stationIsAmbiguous = (stationId: string): boolean =>
    stationCollisions.has(stationId) || stationMachines(stationId).size > 1

  const sessionIsAmbiguous = (sessionId: string): boolean => {
    if (sessionMachines(sessionId).size > 1) return true
    const stations = sessionStations(sessionId)
    return (
      stations.size > 1 ||
      [...stations].some((stationId) => stationIsAmbiguous(stationId))
    )
  }

  const projectMachinePins = (
    stations: readonly WireStation[],
  ): WireMachinePin[] =>
    stations.flatMap((station) => {
      const owners = stationMachines(station.id)
      if (owners.size !== 1) return []
      const owner = [...owners][0]!
      const pinned = owner === "local" ? "local" : machines.get(owner)?.label ?? owner
      const declared = declaredMachines.get(station.id) ?? null
      const ownerHost = owner.slice(owner.indexOf("@") + 1)
      const agrees =
        declared !== null &&
        (declared === pinned || declared === owner || declared === ownerHost)
      return [
        {
          stationId: station.id,
          machineId: owner,
          isThisMachine: owner === "local",
          pinned,
          declared: agrees ? pinned : declared,
        },
      ]
    })

  const samePins = (
    left: readonly WireMachinePin[],
    right: readonly WireMachinePin[],
  ): boolean =>
    left.length === right.length &&
    left.every((pin, index) => {
      const candidate = right[index]
      return (
        candidate !== undefined &&
        pin.stationId === candidate.stationId &&
        pin.machineId === candidate.machineId &&
        pin.pinned === candidate.pinned &&
        pin.declared === candidate.declared
      )
    })

  const publishIfChanged = (
    baselineStationIds: ReadonlySet<string> = new Set(),
  ): void => {
    if (stopped) return
    const nextRevision = revision + 1
    const stations = remintUpdatedStations(
      current.stations,
      project(),
      nextRevision,
      baselineStationIds,
    )
    const machinePins = projectMachinePins(stations)
    const updates = updatingMachines()
    const reach = JSON.stringify(machinesOutOfReach())
    const home = homeGarden()
    const gardens = mergedGardens(stations)
    if (
      sameHomeGarden(home, current.homeGarden) &&
      sameGardens(gardens, current.gardens) &&
      sameStations(stations, current.stations) &&
      samePins(machinePins, current.machinePins ?? []) &&
      sameComposer(local.composer, current.composer) &&
      sameUpdates(updates, publishedUpdates) &&
      reach === publishedReach
    ) {
      return
    }
    publishedUpdates = updates
    publishedReach = reach
    revision = nextRevision
    const outOfReach = machinesOutOfReach()
    current = {
      revision,
      homeGarden: cloneHomeGarden(home),
      gardens,
      stations,
      machinePins,
      ...(outOfReach.length === 0 ? {} : { machinesOutOfReach: outOfReach }),
      ...(local.composer === undefined ? {} : { composer: cloneComposer(local.composer) }),
    }
    for (const subscriber of subscribers) subscriber(current)
  }

  const unsubscribeLocal = options.local.subscribe((snapshot) => {
    if (snapshot.revision <= local.revision) return
    local = snapshot
    publishIfChanged()
  })

  return {
    current: () => current,
    subscribe: (subscriber) => {
      subscribers.add(subscriber)
      return () => subscribers.delete(subscriber)
    },
    machine: (machineId, label, machineOptions) => {
      let machine = machines.get(machineId)
      if (machine === undefined) {
        machine = {
          id: machineId,
          ownsSnapshot: machineOptions?.ownsSnapshot ?? false,
          label,
          state: "provisioning",
          connection: { kind: "reconnecting", attempt: 1 },
          skew: null,
          outOfReach: null,
          declarations: new Map(),
          conditions: new Map(),
          suspended: new Set(),
          generation: 0,
          latestRevision: -1,
          observedDeclarations: new Set(),
          observedSnapshotStations: new Set(),
        }
        machines.set(machineId, machine)
      } else if (label !== machineId && label !== machine.label) {
        machine.label = label
        publishIfChanged()
      }
      const state = machine
      return {
        registerStation: (stationId, title) => {
          const resumed = state.suspended.delete(stationId)
          if (state.declarations.get(stationId) === title && !resumed) return
          const firstDeclaration = !state.observedDeclarations.has(stationId)
          state.observedDeclarations.add(stationId)
          state.declarations.set(stationId, title)
          publishIfChanged(firstDeclaration ? new Set([stationId]) : new Set())
        },
        unregisterStation: (stationId) => {
          if (state.declarations.delete(stationId)) publishIfChanged()
        },
        suspendStation: (stationId) => {
          const removed = state.declarations.delete(stationId)
          if (state.suspended.has(stationId) && !removed) return
          state.suspended.add(stationId)
          publishIfChanged()
        },
        setCondition: (stationId, kind, detail) => {
          const existing = state.conditions.get(stationId)
          if (detail === null) {
            if (existing === undefined || !existing.delete(kind)) return
            if (existing.size === 0) state.conditions.delete(stationId)
          } else {
            if (existing?.get(kind) === detail) return
            const conditions = existing ?? new Map<FrameKind, string>()
            conditions.set(kind, detail)
            state.conditions.set(stationId, conditions)
          }
          publishIfChanged()
        },
        setState: (nextState) => {
          let connection = state.connection
          let standing: MachineState["state"]
          if (nextState === "provisioning") {
            standing = "provisioning"
          } else if (nextState === "ready") {
            standing = "ready"
            connection = { kind: "connected" }
          } else if (nextState === "reconnecting") {
            standing = "reconnecting"
            if (!isDisconnectedState(connection)) connection = { kind: "reconnecting", attempt: 1 }
          } else if (nextState.kind === "updating") {
            connection = nextState
            standing = "updating"
          } else if (nextState.kind === "settling") {
            if (state.state === "settling" && connection.kind === "updating" && connection.from === nextState.from && connection.to === nextState.to) return
            connection = { kind: "updating", from: nextState.from, to: nextState.to, loading: null }
            standing = "settling"
          } else {
            connection = nextState
            standing = isDisconnectedState(nextState)
              ? "reconnecting"
              : state.state === "provisioning" ? "provisioning" : "ready"
          }
          if (state.state === standing && sameConnection(state.connection, connection)) return
          state.state = standing
          state.connection = connection
          settleProgress(state)
          publishIfChanged()
        },
        connectionState: () => state.connection,
        setSkew: (skew) => {
          if (
            state.skew?.remoteBuildId === skew?.remoteBuildId &&
            state.skew?.localBuildId === skew?.localBuildId &&
            state.skew?.choicePath === skew?.choicePath
          ) {
            return
          }
          state.skew = skew
          publishIfChanged()
        },
        setOutOfReach: (standing) => {
          if (sameOutOfReach(state.outOfReach, standing)) return
          state.outOfReach = standing === null ? null : { ...standing }
          publishIfChanged()
        },
        referencedViewFingerprints: (stationId) => {
          const fingerprints = new Set<string>()
          const remote = state.snapshot?.stations.find(
            (station) => station.id === stationId,
          )
          if (remote !== undefined && speaksFor(state, remote)) {
            if (remote.view !== null) fingerprints.add(remote.view.fingerprint)
          }
          const collision = stationCollisions.get(stationId)
          if (collision?.frozenMachineId === state.id) {
            if (
              collision.frozen?.view !== null &&
              collision.frozen?.view !== undefined
            ) {
              fingerprints.add(collision.frozen.view.fingerprint)
            }
          }
          return [...fingerprints]
        },
        beginStream: (_daemonInstanceId, _streamId) => {
          state.generation += 1
          state.latestRevision = -1
          const generation = state.generation
          return {
            publish: (snapshot) => {
              if (
                stopped ||
                generation !== state.generation ||
                snapshot.revision <= state.latestRevision
              ) {
                return
              }
              const baselines = new Set<string>()
              for (const station of snapshot.stations) {
                if (!state.observedSnapshotStations.has(station.id)) {
                  state.observedSnapshotStations.add(station.id)
                  baselines.add(station.id)
                }
              }
              state.latestRevision = snapshot.revision
              state.snapshot = snapshot
              if (state.state === "settling") {
                settleProgress(state)
              } else if (state.state !== "updating") {
                state.state = "ready"
                state.connection = { kind: "connected" }
              }
              publishIfChanged(baselines)
            },
          }
        },
        restore: (snapshot) => {
          if (stopped || state.snapshot !== undefined) return
          for (const station of snapshot.stations) state.observedSnapshotStations.add(station.id)
          state.snapshot = snapshot
          publishIfChanged(new Set(snapshot.stations.map(({ id }) => id)))
        },
      }
    },
    setStationCollision: (stationId, detail, frozenMachineId) => {
      if (detail === null) {
        if (!stationCollisions.delete(stationId)) return
      } else {
        const existing = stationCollisions.get(stationId)
        if (
          existing?.detail === detail &&
          existing.frozenMachineId === frozenMachineId
        ) return
        const frozenMachine =
          frozenMachineId === undefined || frozenMachineId === "local"
            ? undefined
            : machines.get(frozenMachineId)
        const frozen =
          existing !== undefined &&
          existing.frozenMachineId === frozenMachineId
            ? existing.frozen
            : frozenMachineId === "local"
              ? local.stations.find((candidate) => candidate.id === stationId)
              : frozenMachine === undefined
                ? undefined
                : stationsFor(frozenMachine).find(
                    (candidate) => candidate.id === stationId,
                  )
        stationCollisions.set(stationId, {
          detail,
          ...(frozenMachineId === undefined ? {} : { frozenMachineId }),
          ...(frozen === undefined ? {} : { frozen: cloneStation(frozen) }),
        })
      }
      publishIfChanged()
    },
    forgetMachine: (machineId) => {
      const machine = machines.get(machineId)
      if (machine === undefined) return
      machine.generation += 1
      machines.delete(machineId)
      publishIfChanged()
    },
    stationIsAmbiguous,
    updatingMachines,
    machinesOutOfReach,
    sessionIsAmbiguous,
    machineForStation: (stationId) => {
      if (stationCollisions.has(stationId)) return undefined
      const owners = stationMachines(stationId)
      return owners.size === 1 ? [...owners][0] : undefined
    },
    machineForSession: (sessionId) => {
      if (sessionIsAmbiguous(sessionId)) return undefined
      const owners = sessionMachines(sessionId)
      return owners.size === 1 ? [...owners][0] : undefined
    },
    declareMachines: (machines) => {
      if (
        machines.size === declaredMachines.size &&
        [...machines].every(([id, machine]) => declaredMachines.get(id) === machine)
      ) {
        return
      }
      declaredMachines.clear()
      for (const [id, machine] of machines) declaredMachines.set(id, machine)
      publishIfChanged()
    },
    liveSessions: (stationId, machineId) =>
      machines
        .get(machineId)
        ?.snapshot?.stations.find((station) => station.id === stationId)
        ?.sessions.filter((session) => session.alive).length ?? 0,
    stop: () => {
      if (stopped) return
      stopped = true
      for (const machine of machines.values()) machine.generation += 1
      unsubscribeLocal()
      subscribers.clear()
    },
  }
}
