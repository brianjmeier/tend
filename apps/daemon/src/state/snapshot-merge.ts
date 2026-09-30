/** The reading daemon's snapshot: local state plus last-good remote states. */

import { cloneBoards } from "../../../../packages/boards/src/board-geometry"
import { cloneBoardViewers } from "../../../../packages/boards/src/board-hands"
import {
  sameVisibleStation,
  type FrameCondition,
  type WireStation,
  type WireMachinePin,
  type WireSession,
  type WireSnapshot,
  cloneStationDefaults,
  cloneComposer,
} from "./state-document"
import { sameComposer } from "../sessions/composer-recents"
import { duplicateStationMessage } from "../runtime/product-copy"
import { FRAME_KINDS } from "../../../../packages/protocol/src/wire-vocabulary"
import { describeBuildSkew, type BuildSkew } from "../../../../packages/protocol/src/build-version"
import type { FrameKind } from "../../../../packages/protocol/src/wire-vocabulary"
import {
  describeConnectionState,
  isDisconnectedState,
  type ConnectionState,
} from "../../../../packages/protocol/src/connection-state"

export type SnapshotSource = {
  current(): WireSnapshot
  subscribe(subscriber: (snapshot: WireSnapshot) => void): () => void
}

export type RemoteSnapshotStream = {
  publish(snapshot: WireSnapshot): void
}

export type RemoteSnapshotMachine = {
  registerStation(stationId: string, title: string): void
  unregisterStation(stationId: string): void
  /** Keep a remote station's last-good sessions routable as history while a
   * local declaration owns its id. Incoming remote snapshots stay masked. */
  suspendStation(stationId: string): void
  setPending(stationId: string, fingerprint: string | null): void
  setCondition(
    stationId: string,
    kind: "duplicate-id" | "reload-failing",
    detail: string | null,
  ): void
  /** The machine's standing: provisioning (the daemon is being put there),
   *  or its typed connection state. `ready` is `connected`; the bare word
   *  `reconnecting` starts a first attempt on a connected machine and
   *  leaves an already disconnected one where it stands, so an owner
   *  that only knows "it dropped" never resets a counted attempt. */
  setState(state: "provisioning" | "ready" | "reconnecting" | ConnectionState): void
  connectionState(): ConnectionState
  /** The machine runs a newer Tend than this one and was joined as it
   *  stands (CS-04). While it reconnects, the frame's sentence — the typed
   *  connection state's — goes on to name both versions and the choice;
   *  null once a deployment finds no skew. */
  setSkew(skew: BuildSkew | null): void
  referencedViewFingerprints(stationId: string): readonly string[]
  beginStream(daemonInstanceId: string, streamId: string): RemoteSnapshotStream
}

/** What the definitions declare, told to the board by whoever reads the
 *  source tree. Half of every machine pin; the other half is where the
 *  station is actually held, which the merger already knows. The whole
 *  world arrives at once — the one pass that reads every source is also
 *  the only one that can say a definition stopped declaring anything. */
export type MachinePinSink = {
  declareMachines(machines: ReadonlyMap<string, string>): void
}

export type SnapshotMerger = SnapshotSource & MachinePinSink & {
  machine(machineId: string, label: string): RemoteSnapshotMachine
  setStationCollision(
    stationId: string,
    detail: string | null,
    frozenMachineId?: string,
  ): void
  stationIsAmbiguous(stationId: string): boolean
  sessionIsAmbiguous(sessionId: string): boolean
  machineForStation(stationId: string): string | undefined
  machineForSession(sessionId: string): string | undefined
  /** How many sessions the named machine still reports alive for this
   *  station — its own last-good word, not the merged claimant's. */
  liveSessions(stationId: string, machineId: string): number
  stop(): void
}

type MachineState = {
  readonly id: string
  /** The human spelling of this machine — a declaration's host when one has
   *  named it, the canonical `user@hostname` id until then. Refreshed when a
   *  friendlier name arrives, so no machine wears two names for long. */
  label: string
  state: "provisioning" | "ready" | "reconnecting"
  /** The typed state behind `state`; `reconnecting` narrates it. */
  connection: ConnectionState
  /** The adopted newer build, narrated after the state while reconnecting. */
  skew: BuildSkew | null
  readonly declarations: Map<string, string>
  readonly pending: Map<string, string>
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
  pendingVersion:
    station.pendingVersion === null ? null : { ...station.pendingVersion },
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

/** Every station leaving the merger carries this merger's clock. Source
 *  clocks are signals only; comparing their raw numbers across machines
 *  would make ordering depend on unrelated daemon histories. */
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
  /* The merger extends the local writer's clock. Its persisted station stamps
     are therefore already comparable at boot; every later local or remote
     advance is re-minted below after the clocks have diverged. */
  let revision = local.revision
  let current: WireSnapshot = {
    revision,
    stations: local.stations.map(cloneStation),
    machinePins: [],
    ...(local.composer === undefined ? {} : { composer: cloneComposer(local.composer) }),
  }
  const machines = new Map<string, MachineState>()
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

  const stationFrame = (machine: MachineState): FrameCondition | null => {
    if (machine.state === "provisioning") {
      return {
        kind: "provisioning",
        detail: `Uploading the Tend daemon to ${machine.label}…`,
      }
    }
    if (machine.state === "reconnecting") {
      return {
        kind: "reconnecting",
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
              pendingVersion: null,
              sessions: [],
              frame: null,
            }
          : cloneStation(remote)
      const pending = machine.pending.get(stationId)
      projected.pendingVersion =
        pending === undefined ? projected.pendingVersion : { fingerprint: pending }
      projected.frame = standingFrame(projected.frame, stationFrame(machine))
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
      projected.frame = standingFrame(projected.frame, stationFrame(machine))
      stations.push(projected)
    }
    return stations
  }

  /** Whether a machine's last-good snapshot speaks for a station nobody
   * declared to it: the station holds sessions, or it is owned by a session
   * standing on that same snapshot — the one trust an empty owned station
   * can offer, so the reader learns a node before anything enters it. */
  const speaksFor = (machine: MachineState, remote: WireStation): boolean =>
    machine.declarations.has(remote.id) ||
    remote.sessions.length > 0 ||
    (remote.ownerSessionId !== undefined &&
      (machine.snapshot?.stations ?? []).some((station) =>
        station.sessions.some((session) => session.id === remote.ownerSessionId),
      ))

  /** A stopped station carrying sessions is history only while another
   * machine actively declares the same id. Without that replacement it is
   * still the sole, routable owner of its sessions. */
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
    // A missing remote declaration does not surrender its retained custody.
    // Only explicit suspension permits another machine to claim this id.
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

  /** One pin per projected station, in the board's own order. A station
   *  claimed by two machines has no single holder to name — its frame
   *  already carries the standoff — so it takes no pin. */
  const projectMachinePins = (
    stations: readonly WireStation[],
  ): WireMachinePin[] =>
    stations.flatMap((station) => {
      const owners = stationMachines(station.id)
      if (owners.size !== 1) return []
      const owner = [...owners][0]!
      const pinned =
        owner === "local" ? "local" : machines.get(owner)?.label ?? owner
      const declared = declaredMachines.get(station.id) ?? null
      /* An ssh machine answers to three spellings — the declaration's host,
         the canonical `user@hostname` id, and the label the resolve gave
         it. A declaration naming the machine that already holds the station
         is agreement, whatever the spelling, so it is printed in the pin's
         own words rather than drawn as drift. */
      const ownerHost = owner.slice(owner.indexOf("@") + 1)
      const agrees =
        declared !== null &&
        (declared === pinned || declared === owner || declared === ownerHost)
      return [
        {
          stationId: station.id,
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
        pin.pinned === candidate.pinned &&
        pin.declared === candidate.declared
      )
    })

  const publishIfChanged = (
    baselineStationIds: ReadonlySet<string> = new Set(),
  ): void => {
    const nextRevision = revision + 1
    const stations = remintUpdatedStations(
      current.stations,
      project(),
      nextRevision,
      baselineStationIds,
    )
    const machinePins = projectMachinePins(stations)
    if (
      sameStations(stations, current.stations) &&
      samePins(machinePins, current.machinePins ?? []) &&
      sameComposer(local.composer, current.composer)
    ) {
      return
    }
    revision = nextRevision
    current = {
      revision,
      stations,
      machinePins,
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
    machine: (machineId, label) => {
      let machine = machines.get(machineId)
      if (machine === undefined) {
        machine = {
          id: machineId,
          label,
          state: "provisioning",
          connection: { kind: "reconnecting", attempt: 1 },
          skew: null,
          declarations: new Map(),
          pending: new Map(),
          conditions: new Map(),
          suspended: new Set(),
          generation: 0,
          latestRevision: -1,
          observedDeclarations: new Set(),
          observedSnapshotStations: new Set(),
        }
        machines.set(machineId, machine)
      } else if (label !== machineId && label !== machine.label) {
        /* The boot path restores a machine by its canonical id before any
           declaration has named it; the first human spelling to arrive is
           the machine's name from then on. The id itself never overwrites
           a friendlier label. Pins print labels, so the board re-projects. */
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
          const removed = state.declarations.delete(stationId)
          const clearedPending = state.pending.delete(stationId)
          if (removed || clearedPending) publishIfChanged()
        },
        suspendStation: (stationId) => {
          const removed = state.declarations.delete(stationId)
          const clearedPending = state.pending.delete(stationId)
          if (state.suspended.has(stationId) && !removed && !clearedPending) return
          state.suspended.add(stationId)
          publishIfChanged()
        },
        setPending: (stationId, fingerprint) => {
          if (fingerprint === null) {
            if (!state.pending.delete(stationId)) return
          } else {
            if (state.pending.get(stationId) === fingerprint) return
            state.pending.set(stationId, fingerprint)
          }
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
          } else {
            connection = nextState
            /* A typed `connected` on a machine still being provisioned
               keeps the provisioning frame: the daemon is reached, but it
               is the first published snapshot that ends the provisioning. */
            standing = isDisconnectedState(nextState)
              ? "reconnecting"
              : state.state === "provisioning" ? "provisioning" : "ready"
          }
          if (state.state === standing && sameConnection(state.connection, connection)) return
          state.state = standing
          state.connection = connection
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
        referencedViewFingerprints: (stationId) => {
          const fingerprints = new Set<string>()
          const remote = state.snapshot?.stations.find(
            (station) => station.id === stationId,
          )
          if (remote !== undefined && speaksFor(state, remote)) {
            if (remote.view !== null) fingerprints.add(remote.view.fingerprint)
            if (remote.pendingVersion !== null) {
              fingerprints.add(remote.pendingVersion.fingerprint)
            }
          }
          const pending = state.pending.get(stationId)
          if (pending !== undefined) fingerprints.add(pending)
          const collision = stationCollisions.get(stationId)
          if (collision?.frozenMachineId === state.id) {
            if (
              collision.frozen?.view !== null &&
              collision.frozen?.view !== undefined
            ) {
              fingerprints.add(collision.frozen.view.fingerprint)
            }
            if (
              collision.frozen?.pendingVersion !== null &&
              collision.frozen?.pendingVersion !== undefined
            ) {
              fingerprints.add(collision.frozen.pendingVersion.fingerprint)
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
              state.state = "ready"
              state.connection = { kind: "connected" }
              publishIfChanged(baselines)
            },
          }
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
    stationIsAmbiguous,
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
      unsubscribeLocal()
      subscribers.clear()
    },
  }
}
