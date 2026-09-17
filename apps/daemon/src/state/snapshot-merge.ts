/** The reading daemon's snapshot: local state plus last-good remote states. */

import { cloneBoards } from "../../../../packages/boards/src/board-geometry"
import { cloneBoardViewers } from "../../../../packages/boards/src/board-hands"
import {
  sameVisibleContext,
  type FrameCondition,
  type WireContext,
  type WireMachinePin,
  type WireSession,
  type WireSnapshot,
  cloneContextDefaults,
  cloneComposer,
} from "./state-document"
import { cloneInbox, mergeInbox, sameInbox } from "../sessions/inbox"
import { sameComposer } from "../sessions/composer-recents"
import { duplicateContextMessage } from "../runtime/product-copy"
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
  registerContext(contextId: string, title: string): void
  unregisterContext(contextId: string): void
  /** Keep a remote context's last-good sessions routable as history while a
   * local declaration owns its id. Incoming remote snapshots stay masked. */
  suspendContext(contextId: string): void
  setPending(contextId: string, fingerprint: string | null): void
  setCondition(
    contextId: string,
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
  referencedViewFingerprints(contextId: string): readonly string[]
  beginStream(daemonInstanceId: string, streamId: string): RemoteSnapshotStream
}

/** What the definitions declare, told to the board by whoever reads the
 *  source tree. Half of every machine pin; the other half is where the
 *  context is actually held, which the merger already knows. The whole
 *  world arrives at once — the one pass that reads every source is also
 *  the only one that can say a definition stopped declaring anything. */
export type MachinePinSink = {
  declareMachines(machines: ReadonlyMap<string, string>): void
}

export type SnapshotMerger = SnapshotSource & MachinePinSink & {
  machine(machineId: string, label: string): RemoteSnapshotMachine
  setContextCollision(
    contextId: string,
    detail: string | null,
    frozenMachineId?: string,
  ): void
  contextIsAmbiguous(contextId: string): boolean
  sessionIsAmbiguous(sessionId: string): boolean
  machineForContext(contextId: string): string | undefined
  machineForSession(sessionId: string): string | undefined
  /** How many sessions the named machine still reports alive for this
   *  context — its own last-good word, not the merged claimant's. */
  liveSessions(contextId: string, machineId: string): number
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
  readonly observedSnapshotContexts: Set<string>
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

const cloneContext = (context: WireContext): WireContext => ({
  ...context,
  ...(context.defaults === undefined
    ? {}
    : { defaults: cloneContextDefaults(context.defaults) }),
  view: context.view === null ? null : { ...context.view },
  pendingVersion:
    context.pendingVersion === null ? null : { ...context.pendingVersion },
  ...(context.boards === undefined ? {} : { boards: cloneBoards(context.boards) }),
  sessions: context.sessions.map((session) => ({
    ...session,
    mail: { ...session.mail },
    card: { ...session.card },
    ...(session.conversation === undefined
      ? {}
      : { conversation: cloneConversation(session.conversation) }),
  })),
  frame: context.frame === null ? null : { ...context.frame },
})

/** Every context leaving the merger carries this merger's clock. Source
 *  clocks are signals only; comparing their raw numbers across machines
 *  would make ordering depend on unrelated daemon histories. */
const remintUpdatedContexts = (
  previous: readonly WireContext[],
  next: readonly WireContext[],
  nextRevision: number,
  baselineContextIds: ReadonlySet<string>,
): WireContext[] => {
  const previousById = new Map(previous.map((context) => [context.id, context]))
  return next.map((context) => {
    const standing = previousById.get(context.id)
    return {
      ...context,
      updatedRevision:
        baselineContextIds.has(context.id)
          ? (standing?.updatedRevision ?? 0)
          : standing !== undefined &&
              sameVisibleContext(standing, context)
            ? standing.updatedRevision
            : nextRevision,
    }
  })
}

const sameContexts = (
  left: readonly WireContext[],
  right: readonly WireContext[],
): boolean =>
  left.length === right.length &&
  left.every((context, index) => {
    const candidate = right[index]
    return (
      candidate !== undefined &&
      context.updatedRevision === candidate.updatedRevision &&
      sameVisibleContext(context, candidate)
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
  /** The reading daemon's read marks, by item id — applied to every remote
   *  daemon's inbox items as they are merged (inbox.ts). Absent = none. */
  readonly readMarks?: () => ReadonlySet<string>
}): SnapshotMerger => {
  let local = options.local.current()
  /* The merger extends the local writer's clock. Its persisted context stamps
     are therefore already comparable at boot; every later local or remote
     advance is re-minted below after the clocks have diverged. */
  let revision = local.revision
  const readMarks = options.readMarks ?? (() => new Set<string>())
  let current: WireSnapshot = {
    revision,
    contexts: local.contexts.map(cloneContext),
    machinePins: [],
    ...(local.inbox === undefined ? {} : { inbox: cloneInbox(local.inbox) }),
    ...(local.composer === undefined ? {} : { composer: cloneComposer(local.composer) }),
  }
  const machines = new Map<string, MachineState>()
  const declaredMachines = new Map<string, string>()
  const contextCollisions = new Map<
    string,
    {
      readonly detail: string
      readonly frozenMachineId?: string
      readonly frozen?: WireContext
    }
  >()
  const subscribers = new Set<(snapshot: WireSnapshot) => void>()

  const contextFrame = (machine: MachineState): FrameCondition | null => {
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

  const contextsFor = (machine: MachineState): WireContext[] => {
    const byId = new Map(
      (machine.snapshot?.contexts ?? []).map((context) => [context.id, context]),
    )
    const contexts: WireContext[] = []
    for (const [contextId, title] of machine.declarations) {
      const remote = byId.get(contextId)
      const projected: WireContext =
        remote === undefined
          ? {
              id: contextId,
              title,
              updatedRevision: 0,
              draw: null,
              view: null,
              pendingVersion: null,
              sessions: [],
              frame: null,
            }
          : cloneContext(remote)
      const pending = machine.pending.get(contextId)
      projected.pendingVersion =
        pending === undefined ? projected.pendingVersion : { fingerprint: pending }
      projected.frame = standingFrame(projected.frame, contextFrame(machine))
      for (const [kind, detail] of machine.conditions.get(contextId) ?? []) {
        projected.frame = standingFrame(projected.frame, { kind, detail })
      }
      contexts.push(projected)
    }
    for (const remote of machine.snapshot?.contexts ?? []) {
      if (machine.declarations.has(remote.id) || !speaksFor(machine, remote)) {
        continue
      }
      const projected = cloneContext(remote)
      if (machine.suspended.has(remote.id)) {
        projected.frame = {
          kind: "context-unavailable",
          detail: `The context "${remote.id}" is retained on ${machine.label}.`,
        }
      }
      projected.frame = standingFrame(projected.frame, contextFrame(machine))
      contexts.push(projected)
    }
    return contexts
  }

  /** Whether a machine's last-good snapshot speaks for a context nobody
   * declared to it: the context holds sessions, or it is owned by a session
   * standing on that same snapshot — the one trust an empty owned context
   * can offer, so the reader learns a node before anything enters it. */
  const speaksFor = (machine: MachineState, remote: WireContext): boolean =>
    machine.declarations.has(remote.id) ||
    remote.sessions.length > 0 ||
    (remote.ownerSessionId !== undefined &&
      (machine.snapshot?.contexts ?? []).some((context) =>
        context.sessions.some((session) => session.id === remote.ownerSessionId),
      ))

  /** A stopped context carrying sessions is history only while another
   * machine actively declares the same id. Without that replacement it is
   * still the sole, routable owner of its sessions. */
  const isHistoricalSessionRecord = (
    machineId: string,
    context: WireContext,
  ): boolean => {
    if (machineId !== "local" && machines.get(machineId)?.suspended.has(context.id)) {
      return true
    }
    if (
      context.sessions.length === 0 ||
      context.frame?.kind !== "context-unavailable"
    ) {
      return false
    }
    if (machineId === "local") {
      return [...machines.values()].some((machine) =>
        machine.declarations.has(context.id),
      )
    }
    // A missing remote declaration does not surrender its retained custody.
    // Only explicit suspension permits another machine to claim this id.
    return false
  }

  const project = (): WireContext[] => {
    const localContexts = local.contexts.map(cloneContext)
    const remoteContexts = [...machines.values()]
      .sort((left, right) => left.id.localeCompare(right.id))
      .flatMap((machine) =>
        contextsFor(machine).map((context) => ({
          machineId: machine.id,
          context,
        })),
      )
    const all = [
      ...localContexts.map((context) => ({ machineId: "local", context })),
      ...remoteContexts,
    ]
    const byId = new Map<string, typeof all>()
    for (const candidate of all) {
      byId.set(candidate.context.id, [
        ...(byId.get(candidate.context.id) ?? []),
        candidate,
      ])
    }
    const projected: WireContext[] = []
    const seen = new Set<string>()
    for (const { context } of all) {
      if (seen.has(context.id)) continue
      seen.add(context.id)
      const candidates = byId.get(context.id)!
      const collision = contextCollisions.get(context.id)
      const declaredCollision = contextMachines(context.id).size > 1
      if (collision === undefined && !declaredCollision) {
        const claimantSource =
          candidates.find(
            (candidate) =>
              !isHistoricalSessionRecord(candidate.machineId, candidate.context),
          ) ?? candidates[0]!
        const claimant = cloneContext(claimantSource.context)
        const sessionIds = new Set(
          claimant.sessions.map((session) => session.id),
        )
        for (const retained of candidates) {
          if (retained === claimantSource) continue
          for (const session of retained.context.sessions) {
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
      const claimant = cloneContext(
        collision?.frozen ??
          candidates.find((candidate) => candidate.context.sessions.length > 0)
            ?.context ??
          context,
      )
      claimant.frame = standingFrame(claimant.frame, {
        kind: "duplicate-id",
        detail: collision?.detail ?? duplicateContextMessage(context.id),
      })
      projected.push(claimant)
    }
    return projected
  }

  const contextMachines = (contextId: string): Set<string> => {
    const owners = new Set<string>()
    if (
      local.contexts.some(
        (context) =>
          context.id === contextId &&
          !isHistoricalSessionRecord("local", context),
      )
    ) {
      owners.add("local")
    }
    for (const machine of machines.values()) {
      if (
        machine.declarations.has(contextId) ||
        machine.snapshot?.contexts.some(
          (context) =>
            context.id === contextId &&
            speaksFor(machine, context) &&
            !isHistoricalSessionRecord(machine.id, context),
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
      local.contexts.some((context) =>
        context.sessions.some((session) => session.id === sessionId),
      )
    ) {
      owners.add("local")
    }
    for (const machine of machines.values()) {
      if (
        machine.snapshot?.contexts.some((context) =>
          context.sessions.some((session) => session.id === sessionId),
        )
      ) {
        owners.add(machine.id)
      }
    }
    return owners
  }

  const sessionContexts = (sessionId: string): Set<string> => {
    const owners = new Set<string>()
    for (const context of local.contexts) {
      if (context.sessions.some((session) => session.id === sessionId)) {
        owners.add(context.id)
      }
    }
    for (const machine of machines.values()) {
      for (const context of machine.snapshot?.contexts ?? []) {
        if (context.sessions.some((session) => session.id === sessionId)) {
          owners.add(context.id)
        }
      }
    }
    return owners
  }

  const contextIsAmbiguous = (contextId: string): boolean =>
    contextCollisions.has(contextId) || contextMachines(contextId).size > 1

  const sessionIsAmbiguous = (sessionId: string): boolean => {
    if (sessionMachines(sessionId).size > 1) return true
    const contexts = sessionContexts(sessionId)
    return (
      contexts.size > 1 ||
      [...contexts].some((contextId) => contextIsAmbiguous(contextId))
    )
  }

  /** One pin per projected context, in the board's own order. A context
   *  claimed by two machines has no single holder to name — its frame
   *  already carries the standoff — so it takes no pin. */
  const projectMachinePins = (
    contexts: readonly WireContext[],
  ): WireMachinePin[] =>
    contexts.flatMap((context) => {
      const owners = contextMachines(context.id)
      if (owners.size !== 1) return []
      const owner = [...owners][0]!
      const pinned =
        owner === "local" ? "local" : machines.get(owner)?.label ?? owner
      const declared = declaredMachines.get(context.id) ?? null
      /* An ssh machine answers to three spellings — the declaration's host,
         the canonical `user@hostname` id, and the label the resolve gave
         it. A declaration naming the machine that already holds the context
         is agreement, whatever the spelling, so it is printed in the pin's
         own words rather than drawn as drift. */
      const ownerHost = owner.slice(owner.indexOf("@") + 1)
      const agrees =
        declared !== null &&
        (declared === pinned || declared === owner || declared === ownerHost)
      return [
        {
          contextId: context.id,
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
        pin.contextId === candidate.contextId &&
        pin.pinned === candidate.pinned &&
        pin.declared === candidate.declared
      )
    })

  const publishIfChanged = (
    baselineContextIds: ReadonlySet<string> = new Set(),
  ): void => {
    const nextRevision = revision + 1
    const contexts = remintUpdatedContexts(
      current.contexts,
      project(),
      nextRevision,
      baselineContextIds,
    )
    const machinePins = projectMachinePins(contexts)
    const inbox = mergeInbox(
      local.inbox,
      [...machines.values()].map((machine) => machine.snapshot?.inbox),
      readMarks(),
    )
    if (
      sameContexts(contexts, current.contexts) &&
      samePins(machinePins, current.machinePins ?? []) &&
      sameInbox(inbox, current.inbox) &&
      sameComposer(local.composer, current.composer)
    ) {
      return
    }
    revision = nextRevision
    current = {
      revision,
      contexts,
      machinePins,
      inbox,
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
          observedSnapshotContexts: new Set(),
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
        registerContext: (contextId, title) => {
          const resumed = state.suspended.delete(contextId)
          if (state.declarations.get(contextId) === title && !resumed) return
          const firstDeclaration = !state.observedDeclarations.has(contextId)
          state.observedDeclarations.add(contextId)
          state.declarations.set(contextId, title)
          publishIfChanged(firstDeclaration ? new Set([contextId]) : new Set())
        },
        unregisterContext: (contextId) => {
          const removed = state.declarations.delete(contextId)
          const clearedPending = state.pending.delete(contextId)
          if (removed || clearedPending) publishIfChanged()
        },
        suspendContext: (contextId) => {
          const removed = state.declarations.delete(contextId)
          const clearedPending = state.pending.delete(contextId)
          if (state.suspended.has(contextId) && !removed && !clearedPending) return
          state.suspended.add(contextId)
          publishIfChanged()
        },
        setPending: (contextId, fingerprint) => {
          if (fingerprint === null) {
            if (!state.pending.delete(contextId)) return
          } else {
            if (state.pending.get(contextId) === fingerprint) return
            state.pending.set(contextId, fingerprint)
          }
          publishIfChanged()
        },
        setCondition: (contextId, kind, detail) => {
          const existing = state.conditions.get(contextId)
          if (detail === null) {
            if (existing === undefined || !existing.delete(kind)) return
            if (existing.size === 0) state.conditions.delete(contextId)
          } else {
            if (existing?.get(kind) === detail) return
            const conditions = existing ?? new Map<FrameKind, string>()
            conditions.set(kind, detail)
            state.conditions.set(contextId, conditions)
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
        referencedViewFingerprints: (contextId) => {
          const fingerprints = new Set<string>()
          const remote = state.snapshot?.contexts.find(
            (context) => context.id === contextId,
          )
          if (remote !== undefined && speaksFor(state, remote)) {
            if (remote.view !== null) fingerprints.add(remote.view.fingerprint)
            if (remote.pendingVersion !== null) {
              fingerprints.add(remote.pendingVersion.fingerprint)
            }
          }
          const pending = state.pending.get(contextId)
          if (pending !== undefined) fingerprints.add(pending)
          const collision = contextCollisions.get(contextId)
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
              for (const context of snapshot.contexts) {
                if (!state.observedSnapshotContexts.has(context.id)) {
                  state.observedSnapshotContexts.add(context.id)
                  baselines.add(context.id)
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
    setContextCollision: (contextId, detail, frozenMachineId) => {
      if (detail === null) {
        if (!contextCollisions.delete(contextId)) return
      } else {
        const existing = contextCollisions.get(contextId)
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
              ? local.contexts.find((candidate) => candidate.id === contextId)
              : frozenMachine === undefined
                ? undefined
                : contextsFor(frozenMachine).find(
                    (candidate) => candidate.id === contextId,
                  )
        contextCollisions.set(contextId, {
          detail,
          ...(frozenMachineId === undefined ? {} : { frozenMachineId }),
          ...(frozen === undefined ? {} : { frozen: cloneContext(frozen) }),
        })
      }
      publishIfChanged()
    },
    contextIsAmbiguous,
    sessionIsAmbiguous,
    machineForContext: (contextId) => {
      if (contextCollisions.has(contextId)) return undefined
      const owners = contextMachines(contextId)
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
    liveSessions: (contextId, machineId) =>
      machines
        .get(machineId)
        ?.snapshot?.contexts.find((context) => context.id === contextId)
        ?.sessions.filter((session) => session.alive).length ?? 0,
    stop: () => {
      unsubscribeLocal()
      subscribers.clear()
    },
  }
}
