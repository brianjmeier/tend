import type { DaemonRuntime } from "../runtime/daemon-runtime"
/**
 * Hosting (§2): a daemon discovering, running, supervising, and
 * hot-reloading context files. All machinery, never authored.
 *
 * Reconciliation has one single-flight owner and two boot milestones. Before
 * the wire opens it discovers and builds local declarations, arbitrates them
 * with durable remote ownership, and publishes that honest network-free
 * world. The same owned pass then converges remote declarations in the
 * background; ordinary polling repeats the complete pass through `tick()`.
 * Every publication still moves the board from one honest world to the next
 * in a single write, with nothing torn between them.
 *
 * The rules it enforces are §6 and §11, exactly:
 *
 * - A failed reload keeps the last working version running, wearing
 *   `reload-failing` with the builder's own sentence.
 * - A directory whose build has never once succeeded gets a
 *   directory-titled display region — id `dir:<name>`, never an identity a
 *   session can attach to — wearing the same frame.
 * - Two directories declaring one id: neither activates; a running
 *   claimant keeps running, frozen at its version; the labeled frame names
 *   the duplicate context. When neither runs, the id appears once, the id for
 *   a title.
 * - A removed directory (or a changed id — removal and addition in one
 *   edit) stops its code; sessions keep the record alive under
 *   `context-unavailable`, and a record with nothing to keep leaves.
 * - Identity is declared, not located: directories are where code lives,
 *   ids are who contexts are, and the two never mix.
 *
 * Conditions are shared territory: the reconciler owns `duplicate-id`,
 * `reload-failing`, `context-unavailable`; the loop host owns
 * `loop-failing`; later arrivals and adapters own theirs. Each writer
 * replaces only its own kinds, so nobody erases anybody's narration.
 */

import { stat } from "node:fs/promises"
import { join } from "node:path"

import {
  discoverContextDirectories,
  fingerprintContextDirectories,
  type DirectoryFingerprint,
} from "./context-discovery"
import { narrateCondition } from "./condition-narration"
import {
  buildContextBundle,
  loadContextBundle,
} from "./context-build"
import {
  pruneContextPins,
  readContextPin,
  removeContextPin,
  writeContextPin,
  type ContextPin,
  type ContextPinRefusal,
} from "./context-pin"
import { buildContextViewModule } from "./context-view"
import { MAXIMUM_RECENT_CONTEXT_VIEWS } from "../../../../packages/protocol/src/context-view-surface"
import { CONTEXT_VIEW_FILENAME } from "./context-discovery"
import {
  clampDetail,
  startLoopHost,
  type LoopHost,
  type LoopHostOptions,
  type Timers,
  realTimers,
} from "./loop-host"
import {
  expandToJsonSchema,
  validateActionInput,
} from "../../../../packages/tend/src/action-schema"
import {
  prepareContextActivation,
  type ContextActivationLifetime,
} from "./context-activation"
import type { ViewStore } from "./context-view-store"
import type { MachinePinSink } from "../state/snapshot-merge"
import {
  duplicateContextMessage,
  unpinnedActivationMessage,
} from "../runtime/product-copy"
import { toJsonPaint } from "../sessions/tend-handle"
import type {
  ContextActionFacts,
  ContextRecord,
  StateDocument,
  StoredInvocationAnswer,
} from "../state/state-document"
import type { StateWriter } from "../state/state-writer"
import { makeTendHandle } from "../sessions/tend-handle"
import {
  contextActionFacts,
  parseEvery,
  type ActionCaller,
  type AgentProgram,
  type ContextConfig,
  type ContextProps,
  type SessionRemovalReason,
} from "../../../../packages/tend/src/index"
import type {
  AdapterRegistryUpdate,
  PreparedAdapterRegistry,
} from "../sessions/session-host"
import type { FrameKind } from "../../../../packages/protocol/src/wire-vocabulary"

/** The kinds this reconciler owns on a context's condition list. */
const RECONCILER_KINDS: readonly FrameKind[] = [
  "duplicate-id",
  "reload-failing",
  "context-unavailable",
  "unpinned-activation",
]

type Activation = ContextActivationLifetime & {
  /** The entry import graph this code came from. */
  activationFingerprint: string
  /** The whole code/view pair currently published on the snapshot. */
  versionFingerprint: string
  /** The exact controller source this activation evaluated, when retained. */
  contextSource?: Uint8Array
  config: ContextConfig
  actionTools: readonly ActionTool[]
  /** The same list without the actions declared `access: "user"` (§6). */
  agentActionTools: readonly ActionTool[]
  /** The actions this context deliberately publishes to agents elsewhere. */
  globalAgentActionTools: readonly ActionTool[]
}

type ReadyVersion = {
  /** The whole directory fingerprint exposed as pendingVersion. */
  readonly versionFingerprint: string
  /** The entry graph paired with this version's view. */
  readonly activationFingerprint: string
  readonly config: ContextConfig
}

export type ContextReloadReceipt = {
  /** The exact whole code/view pair the host accepted. */
  fingerprint: string
  /** The committed snapshot revision carrying that active pair. */
  revision: number
}

export type ActionTool = {
  readonly name: string
  readonly description: string
  readonly input: ReturnType<typeof expandToJsonSchema>
}

/** Who the action tools are being read for (§6). The user's projection is
 *  every running context's every action. An agent receives its own context's
 *  non-user actions plus every other context's explicit `access: "all"`
 *  exports. */
export type ActionToolAudience =
  | { readonly kind: "user" }
  | { readonly kind: "agent"; readonly contextId: string }

type DirectoryState = {
  name: string
  directory: string
  entryPath: string
  fingerprint?: DirectoryFingerprint
  evaluated?: { fingerprint: string; config: ContextConfig; source: Uint8Array }
  failed?: { fingerprint: string; message: string }
  activation?: Activation
  /** The valid durable pair selected for this daemon boot. */
  restored?: ReadyVersion
  /** A pin is inspected once at boot; later discovery is source-only. */
  pinInspected?: boolean
  /** The repair narration carried by the one disk activation that replaced it. */
  unpinnedFrame?: string
  /** The newest passing whole pair; active or waiting for explicit reload. */
  ready?: ReadyVersion
  /** Built views, each paired to the entry graph it was built beside (§8).
   *  History keeps a running activation's bundle serving while a newer
   *  pair stands ready; only a fingerprint published in a snapshot is ever
   *  fetched. A `source: null` entry records a version with no view
   *  file, so an older bundle cannot answer for a deleted view. */
  views?: Array<{
    fingerprint: string
    activationFingerprint: string
    source: string | null
  }>
  viewFailed?: { fingerprint: string; message: string }
  /** On the reading daemon this directory is discovered here and activated
   *  by its machine daemon; it must never become a local activation. */
  remote?: boolean
  delegatedContextId?: string
}

export type RemoteContextDelegate = {
  ready(): Promise<void>
  ownershipForSource(directoryName: string):
    | { readonly contextId: string }
    | undefined
  ownershipClaims(): readonly {
    readonly contextId: string
    readonly sourceName: string
  }[]
  syncContext(input: {
    readonly directoryName: string
    readonly directory: string
    readonly contextId: string
    readonly title: string
    readonly host: string
    readonly terminalId: string
    readonly fingerprint: string
  }): Promise<void>
  removeContext(contextId: string): Promise<boolean>
  releaseContext(contextId: string): Promise<void>
  setReloadFailure(contextId: string, detail: string | null): void
  setCollision(
    contextId: string,
    detail: string | null,
    frozenOwner?: "local" | "remote",
  ): void
  reconcileSources(
    directoryNames: readonly string[],
    localSources?: readonly { sourceName: string; contextId: string }[],
  ): Promise<void>
  /** Optional only to keep standalone host fixtures source-compatible; the
   * production coordinator always provides it. */
  suspendContext?(contextId: string): Promise<void>
}

type ReloadTarget = {
  readonly contextId: string
  readonly state: DirectoryState
  readonly directory: string
  readonly ready: ReadyVersion
  readonly retainedInvocationId?: string
}

/** What hosting needs from the session host — wired by the daemon entry,
 *  optional so hosting stands alone under test. */
export type SessionWiring = {
  verbsFor(
    contextId: string,
    lease?: import("../sessions/tend-handle").MutationLease,
  ): import("../sessions/tend-handle").SessionVerbs
  prepareAdapterRegistry(
    update: AdapterRegistryUpdate,
    document: StateDocument,
  ): PreparedAdapterRegistry
  resolveAgent?(
    token: string,
  ): { sessionId: string; contextId: string } | undefined
}

export type ContextHost = {
  /** Publish the network-free local/durable world, then keep the first remote
   *  convergence pass owned in the background. The daemon awaits only this
   *  milestone before opening its wire. */
  reconcileBeforeServing(): Promise<void>
  /** Begin the ordinary poll schedule after the wire owns its endpoint. */
  startPolling(): void
  /** One reconcile pass. The poll calls this; tests call it directly. */
  tick(): Promise<void>
  /** Amendment 02: activate one context's newest passing whole pair. */
  reload(
    contextId: string,
    expectedFingerprint?: string,
    retainedInvocationId?: string,
  ): Promise<ContextReloadReceipt>
  /** Drop one context's machine pin, then reconcile: the ledger stops
   *  overriding the definition, and the next pass hosts it where the
   *  definition says. Refuses in the coordinator's own voice. */
  releaseMachinePin(contextId: string): Promise<void>
  /** The §8 view store the wire serves — built bundles per fingerprint. */
  views: ViewStore
  /** Run a context's action (§6): validated input in, JSON answer out.
   *  Runs whenever called, mid-loop included — verbs serialize at the
   *  writer, and userland state between closures is the author's to guard. */
  invokeAction(
    contextId: string,
    actionName: string,
    input: unknown,
    agent?: string | { readonly sessionId: string; readonly contextId: string },
  ): Promise<unknown>
  /** The user's region draw — the same handle implementation without an
   *  activation lease, because app identity survives context reloads. */
  drawContext(contextId: string, view: unknown): Promise<void>
  /** Live actions as tool data, projected for who is asking: the user sees
   *  every running context's actions, an agent its current owner's reachable
   *  ones. */
  actionTools(audience: ActionToolAudience): ActionTool[]
  /** A running context's declared facts, for move legality (§5). `agent`
   *  is the declared agent program's id, when one is declared. */
  declaredFacts(
    contextId: string,
  ): { machine: string; terminal: string; agent?: string } | undefined
  /** The declared agent program, for conversation spawns (chat-surface §5). */
  agentProgram(contextId: string): AgentProgram | undefined
  /** The destination's arrival (§6): runs after a move commits; its
   *  failure lands on the frame, never on the mover. */
  runArrival(
    contextId: string,
    session: { id: string; displayName: string; alive: boolean },
  ): Promise<void>
  /** Whether this context's activation declares a `sessionLifecycle`
   *  section (§6) — the fact spawn records an owner on. */
  declaresSessionLifecycle(contextId: string): boolean
  /** The owner's `remove` hook on its current activation (§6), with its
   *  ordinary context-scoped handle. A hook that throws refuses the verb
   *  that called it — no narration, no frame. */
  runSessionRemoval(
    contextId: string,
    event: {
      reason: SessionRemovalReason
      session: { id: string; displayName: string; alive: boolean }
    },
  ): Promise<void>
  /** The owner's `restore` hook, dispatched before an archived record
   *  returns. Absent section or absent hook is nothing to do. */
  runSessionRestore(
    contextId: string,
    session: { id: string; displayName: string },
  ): Promise<void>
  stop(): Promise<void>
}

export const startContextHosting = (options: {
  readonly runtime: DaemonRuntime
  contextsRoot: string
  stateDirectory: string
  writer: StateWriter
  /** `local` for discovery on the user's computer; a canonical user@hostname
   *  when this daemon is hosting directories synced to that machine. */
  machineId?: string
  timers?: Timers
  /** 0 disables the poll — the caller drives tick() itself. */
  pollIntervalMs?: number
  /** The session host's surface; absent, session verbs answer not-built. */
  sessions?: SessionWiring
  /** Present only on the reading daemon. Remote daemons host their already
   *  synced ssh declarations through the ordinary activation path. */
  remoteContexts?: RemoteContextDelegate
  /** Where the board learns what each definition declares — the half of a
   *  machine pin only the source tree knows. Reading daemon only. */
  machinePins?: MachinePinSink
  /** Fault-injection seam for proving loop construction and start
   *  preparation happen before persistence. */
  prepareLoopHost?: (options: LoopHostOptions) => {
    host: LoopHost
    prepareStart(): () => void
  }
  /** Internal observation seam for a post-wire reconcile defect. */
  reportReconciliationFailure?: (error: unknown) => void
}): ContextHost => {
  const { contextsRoot, stateDirectory, writer } = options
  const hostingScope = options.runtime.scope("hosting")
  const machineId = options.machineId ?? "local"
  const timers = options.timers ?? realTimers
  const pollIntervalMs = options.pollIntervalMs ?? 500
  const directories = new Map<string, DirectoryState>()
  /** Removed directories remain callable until their document removal and
   *  registry retirement commit as one publication handoff. */
  const retirements = new Set<DirectoryState>()
  let stopped = false
  let stopPromise: Promise<void> | undefined
  let inFlight: Promise<void> | null = null
  let beforeServing: Promise<void> | undefined
  let pollingStarted = false
  let pendingReconciliationFailure: unknown | undefined
  let pollTimer: unknown
  let pinsPruned = false
  const reportReconciliationFailure =
    options.reportReconciliationFailure ??
    ((error: unknown) =>
      console.error("[tend] context reconciliation failed:", error))
  const reportReconciliationFailureSafely = (error: unknown): void => {
    try {
      reportReconciliationFailure(error)
    } catch (reportingFailure) {
      console.error(
        "[tend] context reconciliation failure could not be reported:",
        reportingFailure,
      )
    }
  }
  const prepareLoopHost =
    options.prepareLoopHost ??
    ((loopOptions: LoopHostOptions) => {
      const host = startLoopHost(loopOptions)
      return { host, prepareStart: () => host.start }
    })
  const contextProps = (config: ContextConfig) => (): ContextProps => {
    const record = writer
      .current()
      .contexts.find((context) => context.id === config.id)
    return {
      id: config.id,
      title: config.title,
      sessions: (record?.sessions ?? []).map((session) => ({
        id: session.id,
        displayName: session.displayName,
        alive: session.alive,
        ...(session.createdAt === undefined ? {} : { createdAt: session.createdAt }),
        ...(session.lastActiveAt === undefined ? {} : { lastActiveAt: session.lastActiveAt }),
        ...(session.parentId === undefined ? {} : { parentId: session.parentId }),
        /* The same glance the board carries — program beside the summary,
           exactly the wire projection's shape. */
        ...(session.run?.kind === "conversation"
          ? {
              conversation: {
                program: session.run.program,
                ...session.run.summary,
              },
            }
          : {}),
      })),
    }
  }

  type PreparedActivationCommit = {
    /** Deliberately only bounded in-memory installation: all validation and
     *  object construction happened before persistence began. */
    commit(): void
    /** The registry delta is folded into one prepared transaction. */
    registryReplacement?: AdapterRegistryUpdate["replacements"][number]
    removeContextId?: string
    /** Schedules, but never runs, a new loop's first turn. */
    startNext(): void
    /** Old loop draining may await user code, so it begins after publish. */
    drainPrevious(): void
    discard(): Promise<void>
  }

  /** Prepare every operation that can refuse before the writer persists.
   *  The resulting commit performs the synchronous activation-pointer,
   *  adapter-registry and loop-host handoff; it contains no validation and
   *  awaits nothing, so the writer's before-publish phase cannot strand an
   *  accepted document behind a rejected callback. */
  const prepareActivationCommit = (
    state: DirectoryState,
    ready: ReadyVersion,
  ): PreparedActivationCommit => {
    const current = state.activation
    if (
      current !== undefined &&
      current.activationFingerprint === ready.activationFingerprint &&
      current.config.id === ready.config.id
    ) {
      return {
        commit: () => {
          current.versionFingerprint = ready.versionFingerprint
        },
        startNext: () => {},
        drainPrevious: () => {},
        discard: async () => {},
      }
    }

    const config = ready.config
    /* Parsing is one of the few activation steps that may reject; do it now,
       before the document can be accepted. */
    const everyMs =
      config.loop === undefined ? undefined : parseEvery(config.loop.every)
    /* Every projection is decided once from the same declaration the boundary
       refusal reads: user-only actions reach no agent, while all-access
       actions are the context's deliberate cross-context exports (§6). */
    const actionTools: ActionTool[] = []
    const agentActionTools: ActionTool[] = []
    const globalAgentActionTools: ActionTool[] = []
    for (const [name, action] of Object.entries(config.actions ?? {})) {
      const tool: ActionTool = {
        name: `actions.${config.id}.${name}`,
        description: action.description,
        input: expandToJsonSchema(action.input),
      }
      actionTools.push(tool)
      if (action.access !== "user") agentActionTools.push(tool)
      if (action.access === "all") globalAgentActionTools.push(tool)
    }
    const lifetime = prepareContextActivation({
      scope: hostingScope,
      contextId: config.id,
      writer,
      inbox: config.inbox,
      sessionVerbs:
        options.sessions === undefined
          ? undefined
          : (lease) => options.sessions!.verbsFor(config.id, lease),
      prepareLoop:
        config.loop === undefined || everyMs === undefined
          ? undefined
          : (handle, scope) => prepareLoopHost({
              scope,
              contextId: config.id,
              everyMs,
              run: config.loop!.run,
              handle,
              writer,
              contextProps: contextProps(config),
              timers,
              deferFirstRun: true,
            }),
    })
    const next: Activation = {
      activationFingerprint: ready.activationFingerprint,
      versionFingerprint: ready.versionFingerprint,
      /* The same two-arm selection readyConfig makes: the bytes live with
         the evaluation that produced this entry graph, or with the previous
         activation of the same graph (a view-only replacement). */
      contextSource:
        state.evaluated?.fingerprint === ready.activationFingerprint
          ? state.evaluated.source
          : state.activation?.activationFingerprint ===
              ready.activationFingerprint
            ? state.activation.contextSource
            : undefined,
      config,
      actionTools,
      agentActionTools,
      globalAgentActionTools,
      ...lifetime,
    }
    return {
      discard: () => lifetime.retire(),
      commit: () => {
        /* Revoke before swapping the pointer: a straggler from the old loop
           cannot paint over the new pair. Registry methods are concrete Map
           updates in SessionHost; all user input was validated above. */
        void current?.retire()
        next.install()
        state.activation = next
        state.restored = undefined
        state.unpinnedFrame = undefined
      },
      registryReplacement: {
        contextId: config.id,
        terminal: config.machine.terminal,
      },
      removeContextId:
        current !== undefined && current.config.id !== config.id
          ? current.config.id
          : undefined,
      startNext: () => {
        if (stopped) {
          void next.retire()
          return
        }
        next.start()
      },
      drainPrevious: () => {
        /* A hung old run cannot block reload; revocation is the write fence. */
        if (current !== undefined) {
          void current.retire()
        }
      },
    }
  }

  const hostedStates = function* (): Generator<DirectoryState> {
    yield* directories.values()
    yield* retirements
  }

  const activationOf = (contextId: string): Activation | undefined => {
    for (const state of hostedStates()) {
      if (state.activation?.config.id === contextId) return state.activation
    }
    return undefined
  }

  /** The arrival's own kind on the shared condition list — nobody else's. */
  const narrateArrival = (activation: Activation, failure: string | null) =>
    narrateCondition(
      writer,
      activation.config.id,
      "arrival-failing",
      failure,
      () => activationOf(activation.config.id) === activation,
    )

  const declaredFacts = (
    contextId: string,
  ): { machine: string; terminal: string; agent?: string } | undefined => {
    const activation = activationOf(contextId)
    if (activation === undefined) return undefined
    const agent = activation.config.machine.agent
    return {
      machine: machineId,
      terminal: activation.config.machine.terminal.id,
      ...(agent === undefined ? {} : { agent: agent.id }),
    }
  }

  /** The declared agent program itself — conversation spawn's half of the
   *  declaration, live from the activation like every other lookup here. */
  const agentProgram = (contextId: string) =>
    activationOf(contextId)?.config.machine.agent

  const runArrival = async (
    contextId: string,
    session: { id: string; displayName: string; alive: boolean },
  ): Promise<void> => {
    if (stopped) {
      throw new Error(`The context "${contextId}" is not running.`)
    }
    const activation = activationOf(contextId)
    const arrival = activation?.config.arrival
    if (activation === undefined || arrival === undefined) return
    try {
      await arrival.run(activation.handle, session, contextProps(activation.config)())
      await narrateArrival(activation, null)
    } catch (error) {
      await narrateArrival(
        activation,
        clampDetail(
          error instanceof Error ? error.message : String(error),
          "The arrival failed.",
        ),
      )
    }
  }

  const declaresSessionLifecycle = (contextId: string): boolean =>
    activationOf(contextId)?.config.sessionLifecycle !== undefined

  /** The owner's activation, or the refusal that keeps §6 fail-closed: a
   *  session whose owner is not here cannot be removed or returned. */
  const requireLifecycleActivation = (contextId: string): Activation => {
    const activation = stopped ? undefined : activationOf(contextId)
    if (activation === undefined) {
      throw new Error(`The context "${contextId}" is not running.`)
    }
    return activation
  }

  const runSessionRemoval = async (
    contextId: string,
    event: {
      reason: SessionRemovalReason
      session: { id: string; displayName: string; alive: boolean }
    },
  ): Promise<void> => {
    const activation = requireLifecycleActivation(contextId)
    const section = activation.config.sessionLifecycle
    if (section === undefined) return
    await section.remove(
      activation.handle,
      event,
      contextProps(activation.config)(),
    )
  }

  const runSessionRestore = async (
    contextId: string,
    session: { id: string; displayName: string },
  ): Promise<void> => {
    const activation = requireLifecycleActivation(contextId)
    const restore = activation.config.sessionLifecycle?.restore
    if (restore === undefined) return
    await restore(activation.handle, session, contextProps(activation.config)())
  }

  const invokeAction = async (
    contextId: string,
    actionName: string,
    input: unknown,
    agent?: string | { readonly sessionId: string; readonly contextId: string },
  ): Promise<unknown> => {
    /* The caller comes from wire authority, never action input: local agent
       credentials re-resolve here, while a remote daemon forwards the
       identity it already verified over the authenticated daemon channel. */
    let caller: ActionCaller = { kind: "user" }
    let agentContextId: string | undefined
    if (agent !== undefined) {
      const identity =
        typeof agent === "string"
          ? options.sessions?.resolveAgent?.(agent)
          : agent
      if (identity === undefined) {
        throw new Error(
          "The Tend session credential cannot reach that procedure.",
        )
      }
      agentContextId = identity.contextId
      caller = { kind: "agent", sessionId: identity.sessionId }
    }
    if (stopped) {
      throw new Error(`The context "${contextId}" is not running.`)
    }
    const activation = activationOf(contextId)
    if (activation === undefined) {
      throw new Error(`The context "${contextId}" is not running.`)
    }
    const actions = activation.config.actions
    const action =
      actions !== undefined && Object.hasOwn(actions, actionName)
        ? actions[actionName]
        : undefined
    if (action === undefined) {
      throw new Error(
        `The context "${contextId}" has no action "${actionName}".`,
      )
    }
    if (action.access === "user" && caller.kind === "agent") {
      throw new Error(
        `The action "${actionName}" is the user's; the Tend session credential cannot reach it.`,
      )
    }
    if (
      caller.kind === "agent" &&
      agentContextId !== contextId &&
      action.access !== "all"
    ) {
      throw new Error(
        "The Tend session credential cannot reach that procedure.",
      )
    }
    const decoded = validateActionInput(action.input, input ?? {})
    const result = await action.run(
      activation.handle,
      decoded as never,
      { ...contextProps(activation.config)(), caller },
    )
    /* A JSON result (§6): normalized by the same walk a draw takes, so a
       value JSON cannot carry refuses with its path named. */
    return result === undefined ? {} : toJsonPaint(result, "the action result")
  }

  const actionTools = (audience: ActionToolAudience) => {
    const tools: ActionTool[] = []
    for (const context of writer.current().contexts) {
      const activation = activationOf(context.id)
      if (activation !== undefined) {
        tools.push(
          ...(audience.kind === "agent"
            ? context.id === audience.contextId
              ? activation.agentActionTools
              : activation.globalAgentActionTools
            : activation.actionTools),
        )
      }
    }
    return tools
  }

  const evaluate = async (state: DirectoryState, fingerprint: string) => {
    try {
      const bundle = await buildContextBundle({
        runtime: options.runtime,
        entryPath: state.entryPath,
        directoryName: state.name,
        stateDirectory,
      })
      const config = bundle.config
      if (
        machineId === "local" &&
        config.machine.transport !== "local" &&
        options.remoteContexts === undefined
      ) {
        throw new Error(
          "The context declares an ssh machine; only local({...}) is hosted until machines land.",
        )
      }
      if (machineId !== "local" && config.machine.transport !== "ssh") {
        throw new Error(
          "The synced context does not declare the remote machine that received it.",
        )
      }
      state.evaluated = { fingerprint, config, source: bundle.source }
      state.remote =
        machineId === "local" && config.machine.transport === "ssh"
      if (state.remote) {
        /* A directory that turned remote takes its local pin with it — here,
           because evaluation is the one place that learns the transport and
           runs only when the entry actually changed. */
        state.pinInspected = true
        await removeContextPin({ stateDirectory, directoryName: state.name })
      }
      state.failed = undefined
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      state.failed = {
        fingerprint,
        message: clampDetail(message, "The reload failed."),
      }
      state.evaluated = undefined
    }
  }


  /** Restore one receipt, or say why one could not be: a refusal, or
   *  `undefined` for the quiet outcomes (restored, or a pin that now
   *  belongs to a remote machine). */
  const restoreFrom = async (
    state: DirectoryState,
    pin: ContextPin,
  ): Promise<ContextPinRefusal | undefined> => {
    let config: ContextConfig
    try {
      config = await loadContextBundle({ bundlePath: pin.contextPath })
    } catch (error) {
      console.error(
        `[tend] pin restore for ${state.name} failed:`,
        error instanceof Error ? error.message : error,
      )
      return "invalid"
    }
    if (config.machine.transport !== "local") {
      await removeContextPin({ stateDirectory, directoryName: state.name })
      return undefined
    }
    const views = (state.views ??= [])
    if (!views.some((view) => view.fingerprint === pin.fingerprint)) {
      views.push({
        fingerprint: pin.fingerprint,
        activationFingerprint: pin.activationFingerprint,
        source: pin.viewSource,
      })
    }
    state.restored = Object.freeze({
      versionFingerprint: pin.fingerprint,
      activationFingerprint: pin.activationFingerprint,
      config,
    })
    return undefined
  }

  /** Restore one local receipt. Discovery remains the authority for the
   * current directory, which may stand ready behind the restored pair. The
   * frame only speaks for a context the document remembers activating —
   * a first sighting has no pin to miss. */
  const restorePinnedActivation = async (state: DirectoryState): Promise<void> => {
    const pinRead = await readContextPin({
      stateDirectory,
      directoryName: state.name,
    })
    const refusal =
      "pin" in pinRead ? await restoreFrom(state, pinRead.pin) : pinRead.refusal
    if (refusal === undefined) return
    const config = state.evaluated?.config
    if (
      config?.machine.transport === "local" &&
      writer.current().contexts.some((context) => context.id === config.id)
    ) {
      state.unpinnedFrame = unpinnedActivationMessage(refusal)
    }
  }

  type Desired = {
    id: string
    title: string
    /** The definition's icon and titled actions (ledger 177). */
    icon?: string
    actions?: ContextActionFacts[]
    conditions: Array<{ kind: FrameKind; detail: string }>
    real: boolean
    /** Whether the version that will run has a loop — a loop-failing
     *  condition with no loop to own it could otherwise never end. */
    hasLoop: boolean
    /** Same rule for arrivals: the narration ends with its owner. */
    hasArrival: boolean
    /** The built view the wire should point at, when the context has one. */
    view: { href: string; fingerprint: string } | null
    pendingVersion: { fingerprint: string } | null
  }
  type ActivationAction = {
    state: DirectoryState
    ready: ReadyVersion
  }

  const viewFor = (
    state: DirectoryState,
    versionFingerprint: string | undefined,
    contextId: string,
  ): Desired["view"] => {
    if (versionFingerprint === undefined) return null
    const version = state.views?.find(
      (candidate) => candidate.fingerprint === versionFingerprint,
    )
    return version?.source == null
      ? null
      : {
          href: `/v1/views/${contextId}/${version.fingerprint}`,
          fingerprint: version.fingerprint,
        }
  }

  const pruneViewHistory = (state: DirectoryState): void => {
    const versions = state.views
    if (versions === undefined || versions.length <= MAXIMUM_RECENT_CONTEXT_VIEWS) {
      return
    }
    const retained = new Set(
      versions.slice(-MAXIMUM_RECENT_CONTEXT_VIEWS),
    )
    /* A collision or failed reload can leave active and ready pairs outside
       the recent window. Preserve both exact versions while they can still
       be published or served. */
    for (const versionFingerprint of [
      state.activation?.versionFingerprint,
      state.restored?.versionFingerprint,
      state.ready?.versionFingerprint,
    ]) {
      if (versionFingerprint === undefined) continue
      const version = versions.find(
        (candidate) => candidate.fingerprint === versionFingerprint,
      )
      if (version !== undefined) retained.add(version)
    }
    state.views = versions.filter((version) => retained.has(version))
  }

  let durableOwnershipClaims: readonly {
    readonly contextId: string
    readonly sourceName: string
  }[] = []

  /**
   * The §6/§11 world, computed without side effects: what the board should
   * say, and which activations must change to make it true. The document is
   * written before any loop starts, so a first run always finds its region.
   */
  const computeWorld = (
    reloadTarget?: ReloadTarget,
    deferredRemoteStates: ReadonlySet<DirectoryState> = new Set(),
  ): {
    desired: Desired[]
    actions: ActivationAction[]
    seenIds: Set<string>
  } => {
    const ordered = [...directories.values()].sort((left, right) =>
      left.name.localeCompare(right.name),
    )

    /* Who claims which id, as the world on disk intends it now. */
    const readyToRun = (state: DirectoryState): ReadyVersion | undefined =>
      state === reloadTarget?.state
        ? reloadTarget.ready
        : state.activation === undefined
          ? state.restored ?? state.ready
          : undefined
    const willRunOf = (state: DirectoryState): ContextConfig | undefined =>
      readyToRun(state)?.config ?? state.activation?.config
    const isRemote = (state: DirectoryState): boolean =>
      state.remote === true || deferredRemoteStates.has(state)
    const claimIdOf = (state: DirectoryState): string | undefined =>
      isRemote(state)
        ? deferredRemoteStates.has(state)
          ? state.delegatedContextId
          : state.evaluated?.config.id ?? state.delegatedContextId
        : willRunOf(state)?.id
    const claims = new Map<string, string[]>()
    for (const state of ordered) {
      const contextId = claimIdOf(state)
      if (contextId !== undefined) {
        claims.set(contextId, [...(claims.get(contextId) ?? []), state.name])
      }
    }
    for (const claim of durableOwnershipClaims) {
      const sourceNames = claims.get(claim.contextId) ?? []
      if (!sourceNames.includes(claim.sourceName)) {
        claims.set(
          claim.contextId,
          [...sourceNames, claim.sourceName].sort((left, right) =>
            left.localeCompare(right),
          ),
        )
      }
    }
    /* Which ids already have a running claimant — wherever it sorts. A
       colliding placeholder must never shadow the record a running context
       owns: that would replace its title, draw, and sessions with nothing. */
    const runningIds = new Set<string>()
    for (const state of ordered) {
      const runningId = state.activation?.config.id
      if (runningId !== undefined) runningIds.add(runningId)
      if (state.delegatedContextId !== undefined) {
        runningIds.add(state.delegatedContextId)
      }
    }
    for (const claim of durableOwnershipClaims) {
      runningIds.add(claim.contextId)
    }

    const desired: Desired[] = []
    const actions: ActivationAction[] = []
    const seenIds = new Set<string>()

    for (const state of ordered) {
      const current = state.fingerprint
      if (current === undefined) continue
      const failedCurrent =
        state.failed?.fingerprint === current.activation
          ? state.failed
          : undefined
      const willRun = willRunOf(state)
      const claimId = claimIdOf(state)
      const claimants = claimId === undefined ? [] : (claims.get(claimId) ?? [])
      const colliding = claimants.length > 1
      if (isRemote(state)) {
        if (
          colliding &&
          claimId !== undefined &&
          !runningIds.has(claimId) &&
          !seenIds.has(claimId)
        ) {
          seenIds.add(claimId)
          desired.push({
            id: claimId,
            title: claimId,
            conditions: [
              {
                kind: "duplicate-id",
                detail: duplicateContextMessage(claimId),
              },
            ],
            real: false,
            hasLoop: false,
            hasArrival: false,
            view: null,
            pendingVersion: null,
          })
        }
        continue
      }

      if (willRun === undefined) {
        /* Nothing has ever evaluated here: the directory-titled region. */
        if (failedCurrent !== undefined) {
          const id = `dir:${state.name}`
          if (!seenIds.has(id)) {
            seenIds.add(id)
            desired.push({
              id,
              title: state.name,
              conditions: [
                { kind: "reload-failing", detail: failedCurrent.message },
              ],
              real: false,
              hasLoop: false,
              hasArrival: false,
              view: null,
              pendingVersion: null,
            })
          }
        }
        continue
      }

      const conditions: Array<{ kind: FrameKind; detail: string }> = []
      if (colliding) {
        conditions.push({
          kind: "duplicate-id",
          detail: duplicateContextMessage(willRun.id),
        })
      }
      if (
        failedCurrent !== undefined &&
        (state.activation !== undefined || state.restored !== undefined)
      ) {
        conditions.push({
          kind: "reload-failing",
          detail: failedCurrent.message,
        })
      }
      if (state.unpinnedFrame !== undefined) {
        conditions.push({
          kind: "unpinned-activation",
          detail: state.unpinnedFrame,
        })
      }
      /* A broken view narrates on the same kind — the entry may be healthy
         while the view is not, and only one sentence per kind stands, so
         the entry's failure wins when both are present. */
      if (
        failedCurrent === undefined &&
        state.viewFailed?.fingerprint === current.whole
      ) {
        conditions.push({
          kind: "reload-failing",
          detail: state.viewFailed.message,
        })
      }
      if (colliding) {
        if (state.activation === undefined) {
          /* Never-running claimants surface the id once, the id for a
             title — and only when nobody runs it: a running claimant owns
             the entry wherever it sorts. */
          if (!runningIds.has(willRun.id) && !seenIds.has(willRun.id)) {
            seenIds.add(willRun.id)
            desired.push({
              id: willRun.id,
              title: willRun.id,
              conditions,
              real: false,
              hasLoop: false,
              hasArrival: false,
              view: null,
              pendingVersion: null,
            })
          }
          continue
        }
        /* A collision freezes what runs: the running claimant keeps its
           version, upgrades wait for the collision to end. */
        const running = state.activation.config
        if (!seenIds.has(running.id)) {
          seenIds.add(running.id)
          desired.push({
            id: running.id,
            title: running.title,
            ...(running.icon === undefined ? {} : { icon: running.icon }),
            actions: contextActionFacts(running),
            conditions,
            real: true,
            hasLoop: running.loop !== undefined,
            hasArrival: running.arrival !== undefined,
            view: viewFor(
              state,
              state.activation.versionFingerprint,
              running.id,
            ),
            pendingVersion:
              state.ready !== undefined &&
              state.ready.versionFingerprint !==
                state.activation.versionFingerprint
                ? { fingerprint: state.ready.versionFingerprint }
                : null,
          })
        }
        continue
      }

      const ready = readyToRun(state)
      if (
        ready !== undefined &&
        state.activation?.versionFingerprint !== ready.versionFingerprint
      ) {
        actions.push({
          state,
          ready,
        })
      }
      if (!seenIds.has(willRun.id)) {
        seenIds.add(willRun.id)
        desired.push({
          id: willRun.id,
          title: willRun.title,
          ...(willRun.icon === undefined ? {} : { icon: willRun.icon }),
          actions: contextActionFacts(willRun),
          conditions,
          real: true,
          hasLoop: willRun.loop !== undefined,
          hasArrival: willRun.arrival !== undefined,
          view: viewFor(
            state,
            ready?.versionFingerprint ?? state.activation?.versionFingerprint,
            willRun.id,
          ),
          pendingVersion:
            state.ready !== undefined &&
            state.ready.versionFingerprint !==
              (ready?.versionFingerprint ??
                state.activation?.versionFingerprint)
              ? { fingerprint: state.ready.versionFingerprint }
              : null,
        })
      }
    }
    return { desired, actions, seenIds }
  }

  const reloadRefusal = (contextId: string): Error =>
    new Error(`The context "${contextId}" has no update ready to reload.`)

  const withAtomicReloadReceipt = (
    document: StateDocument,
    invocationId: string,
    receipt: ContextReloadReceipt,
  ): StateDocument => {
    const invocations = Object.create(null) as Record<
      string,
      StoredInvocationAnswer
    >
    for (const [id, answer] of Object.entries(document.invocations)) {
      if (id !== invocationId) invocations[id] = answer
    }
    invocations[invocationId] = {
      outcome: "result",
      result: receipt,
    }
    return {
      ...document,
      invocations,
      retainedInvocations: document.retainedInvocations.includes(invocationId)
        ? document.retainedInvocations
        : [...document.retainedInvocations, invocationId],
    }
  }

  const assertReloadTarget = (target: ReloadTarget): void => {
    const { contextId, state, ready } = target
    if (
      directories.get(state.name) !== state ||
      state.directory !== target.directory ||
      state.activation?.config.id !== contextId ||
      state.activation.versionFingerprint === ready.versionFingerprint ||
      !state.views?.some(
        (view) =>
          view.fingerprint === ready.versionFingerprint &&
          view.activationFingerprint === ready.activationFingerprint,
      )
    ) {
      throw reloadRefusal(contextId)
    }
    const claimants = [...directories.values()]
      .filter((candidate) => {
        if (candidate === state) return true
        const config = candidate.ready?.config ?? candidate.activation?.config
        return config?.id === ready.config.id
      })
      .map((candidate) => candidate.name)
      .sort((left, right) => left.localeCompare(right))
    if (claimants.length > 1) {
      throw new Error(duplicateContextMessage(ready.config.id))
    }
  }

  const publishWorld = async (
    reloadTarget?: ReloadTarget,
    remoteHandoff?: DirectoryState,
    deferredRemoteStates?: ReadonlySet<DirectoryState>,
  ): Promise<{
    document: StateDocument
    receipt?: ContextReloadReceipt
  }> => {
    if (reloadTarget !== undefined) assertReloadTarget(reloadTarget)
    const { desired, actions, seenIds } = computeWorld(
      reloadTarget,
      deferredRemoteStates,
    )
    const prepared: PreparedActivationCommit[] = []
    let committed = false
    try {
      for (const action of actions) prepared.push(prepareActivationCommit(action.state, action.ready))
      const pinActivations = actions.filter(
        ({ state, ready }) => state.restored !== ready,
      )
      // New controller code owns a new projection. Retain the old opaque draw,
      // but let its next draw publish fresh rows; kept read history is separate.
      const resetInbox = new Set(actions.filter(({ state, ready }) =>
        ready.config.inbox === undefined ||
        (state.activation !== undefined && state.activation.activationFingerprint !== ready.activationFingerprint),
      ).map(({ ready }) => ready.config.id))
      const retiring = [...retirements]
      const remoteRetiring =
        remoteHandoff?.activation === undefined
          ? []
          : [{ state: remoteHandoff, activation: remoteHandoff.activation }]
      const registryUpdate: AdapterRegistryUpdate = {
        removeContextIds: [
          ...retiring.flatMap((state) =>
            state.activation === undefined ? [] : [state.activation.config.id],
          ),
          ...remoteRetiring.map(({ activation }) => activation.config.id),
          ...prepared.flatMap((activation) =>
            activation.removeContextId === undefined
              ? []
              : [activation.removeContextId],
          ),
        ],
        replacements: prepared.flatMap((activation) =>
          activation.registryReplacement === undefined
            ? []
            : [activation.registryReplacement],
        ),
      }
      let registry: PreparedAdapterRegistry | undefined
      let receipt: ContextReloadReceipt | undefined

      const published = await writer.writeIfChanged(
        (document: StateDocument): StateDocument | undefined => {
          const existing = new Map(
            document.contexts.map((context) => [context.id, context]),
          )
          const next: ContextRecord[] = desired.map((entry) => {
            /* EVERY entry preserves what the document already holds for its id —
               placeholders included: a duplicate-id standoff over a dormant
               record must not erase its sessions (§11 keeps them), its draw, or
               its title. Display regions (dir:*) never collide with real ids,
               so this is a no-op for them. */
            const record = existing.get(entry.id)
            const preserved = (record?.conditions ?? []).filter(
              (condition) =>
                !RECONCILER_KINDS.includes(condition.kind) &&
                /* A loop-failing narration whose owner no longer exists could
                   never be taken back — the loop-less version has no run to
                   succeed. It ends with the loop that raised it. */
                !(condition.kind === "loop-failing" && !entry.hasLoop) &&
                !(condition.kind === "arrival-failing" && !entry.hasArrival),
            )
            const icon = entry.real ? entry.icon : record?.icon
            const actions = entry.real ? entry.actions : record?.actions
            return {
              id: entry.id,
              title: entry.real ? entry.title : (record?.title ?? entry.title),
              ...(icon === undefined ? {} : { icon }),
              ...(actions === undefined ? {} : { actions }),
              updatedRevision: record?.updatedRevision ?? 0,
              /* The user's defaults are the record's, not the version's: a
                 reload or a standoff never resets what a context's sessions
                 wear. */
              ...(record?.defaults === undefined
                ? {}
                : { defaults: record.defaults }),
              draw: record?.draw ?? null,
              ...(record?.inboxItems === undefined || resetInbox.has(entry.id)
                ? {}
                : { inboxItems: record.inboxItems }),
              view: entry.real ? entry.view : null,
              pendingVersion: entry.real ? entry.pendingVersion : null,
              conditions: [...preserved, ...entry.conditions],
              sessions: record?.sessions ?? [],
            }
          })
          /* Records nothing on disk speaks for anymore: sessions keep them
             alive under context-unavailable; empty ones leave with their code. */
          for (const context of document.contexts) {
            if (seenIds.has(context.id)) continue
            if (context.sessions.length === 0) continue
            next.push({
              ...context,
              view: null,
              pendingVersion: null,
              conditions: [
                ...context.conditions.filter(
                  (condition) =>
                    !RECONCILER_KINDS.includes(condition.kind) &&
                    /* The removed context's code is stopped; a loop narration
                       with no loop behind it would stand forever. */
                    condition.kind !== "loop-failing" &&
                    condition.kind !== "arrival-failing",
                ),
                {
                  kind: "context-unavailable",
                  detail: `No directory declares "${context.id}" anymore.`,
                },
              ],
            })
          }
          const unchanged =
            JSON.stringify(next) === JSON.stringify(document.contexts)
          if (
            unchanged &&
            prepared.length === 0 &&
            retiring.length === 0 &&
            remoteRetiring.length === 0
          ) {
            return undefined
          }
          let nextDocument = unchanged
            ? document
            : { ...document, contexts: next }
          if (reloadTarget?.retainedInvocationId !== undefined) {
            receipt = {
              fingerprint: reloadTarget.ready.versionFingerprint,
              revision: document.revision + 1,
            }
            nextDocument = withAtomicReloadReceipt(
              nextDocument,
              reloadTarget.retainedInvocationId,
              receipt,
            )
          }
          /* This callback runs inside the writer's serialization, before
             persistence. Prepare against the exact document being accepted so a
             session write already ahead of this publication cannot lose its
             historical adapter. */
          registry = options.sessions?.prepareAdapterRegistry(
            registryUpdate,
            nextDocument,
          )
          return nextDocument
        },
        () => {
          /* Persistence is complete and writer.current() is the new document,
             but stream subscribers have not seen it yet. Switch every action,
             arrival, adapter and loop lookup in this synchronous handoff. */
          registry?.commit()
          for (const state of retiring) {
            void state.activation?.retire()
            retirements.delete(state)
          }
          for (const { state, activation } of remoteRetiring) {
            if (state.activation !== activation) continue
            void activation.retire()
            state.activation = undefined
          }
          for (const activation of prepared) activation.commit()
          committed = true
        },
      )
      /* The receipt is written between the pointer committing and the loops
         starting: later would let a loop's first publication race the reload's
         own receipt (pinned by the scheduler-throw reload test). */
      await persistActivatedPins(pinActivations)
      for (const activation of prepared) activation.startNext()
      for (const activation of prepared) activation.drainPrevious()
      for (const state of retiring) {
        const activation = state.activation
        if (activation !== undefined) {
          void activation.retire()
        }
      }
      for (const { activation } of remoteRetiring) {
        void activation.retire()
      }
      return { document: published, receipt }
    } catch (error) {
      if (!committed) await Promise.allSettled(prepared.map(activation => activation.discard()))
      throw error
    }
  }

  /* Every publication computes its whole-board projection inside this
     queue. The writer already serializes persistence, but computing outside
     that queue would let concurrent per-context reloads carry stale desired
     worlds and overwrite one another after both had been accepted. */
  let publicationTail: Promise<void> = Promise.resolve()
  const serializePublication = <Result>(
    publish: () => Promise<Result>,
  ): Promise<Result> => {
    const publication = publicationTail.then(publish)
    publicationTail = publication.then(
      () => undefined,
      () => undefined,
    )
    return publication
  }
  const syncDocument = (
    reloadTarget?: ReloadTarget,
    remoteHandoff?: DirectoryState,
    deferredRemoteStates?: ReadonlySet<DirectoryState>,
  ): Promise<{
    document: StateDocument
    receipt?: ContextReloadReceipt
  }> => {
    return serializePublication(() =>
      publishWorld(reloadTarget, remoteHandoff, deferredRemoteStates),
    )
  }

  /** A successful disk activation leaves its receipt after its pointer is
   * published and before its loop begins; a failed reload keeps the old pin. */
  const persistActivatedPins = async (
    activations: readonly ActivationAction[],
  ): Promise<void> => {
    if (machineId !== "local") return
    /* Receipts touch disjoint directories; a cold boot with many
       activations writes them side by side. */
    await Promise.all(
      activations.map(async ({ state, ready }) => {
        if (state.remote === true) return
        const active = state.activation
        if (
          active === undefined ||
          active.versionFingerprint !== ready.versionFingerprint ||
          active.contextSource === undefined
        ) {
          return
        }
        const viewSource = state.views?.find(
          (view) =>
            view.fingerprint === ready.versionFingerprint &&
            view.activationFingerprint === ready.activationFingerprint,
        )?.source
        if (viewSource === undefined) return
        await writeContextPin({
          stateDirectory,
          directoryName: state.name,
          fingerprint: ready.versionFingerprint,
          activationFingerprint: ready.activationFingerprint,
          contextSource: active.contextSource,
          viewSource,
        })
      }),
    )
  }

  const activeCollisions = new Set<string>()

  const pass = async (mode: "local" | "full" = "full") => {
    const localOnly = mode === "local"
    const deferredRemoteStates = new Set<DirectoryState>()
    await options.remoteContexts?.ready()
    if (stopped) return
    const found = await discoverContextDirectories(contextsRoot)
    if (stopped) return
    const present = new Set(found.map((entry) => entry.name))
    if (!pinsPruned && machineId === "local") {
      await pruneContextPins({ stateDirectory, directoryNames: present })
      pinsPruned = true
    }
    durableOwnershipClaims = options.remoteContexts?.ownershipClaims() ?? []

    /* Local removal can be admitted immediately (and must invalidate a
       queued reload promptly). Remote removal waits for the full discovery
       snapshot below so a directory rename is reconciled by identity. */
    for (const [name, state] of directories) {
      if (!present.has(name) && state.delegatedContextId === undefined) {
        directories.delete(name)
        retirements.add(state)
        /* The receipt leaves with its directory, not at the next boot. */
        if (machineId === "local") {
          await removeContextPin({ stateDirectory, directoryName: name })
        }
      }
    }

    /* Preserve removal admission ahead of the comparatively expensive graph
       scan. Besides matching the pre-worker ordering, this invalidates queued
       reloads as soon as discovery proves their directory is gone. */
    const fingerprints = await fingerprintContextDirectories(
      found.map((entry) => entry.directory),
      { runtime: options.runtime },
    )
    if (stopped) return

    /* Establish every declaration before any activation/sync side effect.
       Global duplicate arbitration must see local and SSH sources together. */
    for (const [index, entry] of found.entries()) {
      const state = directories.get(entry.name) ?? {
        name: entry.name,
        directory: entry.directory,
        entryPath: entry.entryPath,
      }
      directories.set(entry.name, state)
      const owned = options.remoteContexts?.ownershipForSource(entry.name)
      if (owned !== undefined && state.delegatedContextId === undefined) {
        state.delegatedContextId = owned.contextId
        state.remote = true
      }
      state.fingerprint = fingerprints[index]!
      const target = state.fingerprint.activation
      const alreadyKnown =
        state.activation?.activationFingerprint === target ||
        state.evaluated?.fingerprint === target ||
        state.failed?.fingerprint === target
      if (!alreadyKnown) {
        await evaluate(state, target)
        if (stopped) return
      }
      /* One inspection per directory per daemon: a remote directory already
         took its pin with it inside `evaluate`, so only local ones restore. */
      if (
        machineId === "local" &&
        state.pinInspected !== true &&
        state.remote !== true
      ) {
        state.pinInspected = true
        await restorePinnedActivation(state)
      }
    }

    durableOwnershipClaims = options.remoteContexts?.ownershipClaims() ?? []
    const durableClaims = durableOwnershipClaims

    const claims = new Map<string, Set<string>>()
    const addClaim = (contextId: string, sourceName: string): void => {
      const sources = claims.get(contextId) ?? new Set<string>()
      sources.add(sourceName)
      claims.set(contextId, sources)
    }
    /* The machine each definition names, gathered in the one pass that reads
       every source. A directory whose entry no longer evaluates declares
       nothing, and simply leaves this map. */
    const declaredMachines = new Map<string, string>()
    for (const state of directories.values()) {
      if (!present.has(state.name)) continue
      const target = state.fingerprint?.activation
      const config =
        target !== undefined && state.evaluated?.fingerprint === target
          ? state.evaluated.config
          : state.activation?.config
      const contextId = config?.id ?? state.delegatedContextId
      if (contextId !== undefined) {
        addClaim(contextId, state.name)
      }
      if (contextId !== undefined && config !== undefined) {
        declaredMachines.set(
          contextId,
          config.machine.transport === "ssh" ? config.machine.host : "local",
        )
      }
    }
    options.machinePins?.declareMachines(declaredMachines)
    for (const claim of durableClaims) {
      addClaim(claim.contextId, claim.sourceName)
    }
    const collisions = new Map(
      [...claims]
        .filter(([, names]) => names.size > 1)
        .map(([contextId]) => [
          contextId,
          duplicateContextMessage(contextId),
        ]),
    )
    const durableContextIds = new Set(
      durableClaims.map(({ contextId }) => contextId),
    )
    for (const contextId of new Set([
      ...activeCollisions,
      ...collisions.keys(),
    ])) {
      const runningClaimants = new Set<"local" | "remote">()
      for (const state of directories.values()) {
        if (state.activation?.config.id === contextId) {
          runningClaimants.add("local")
        }
        if (state.delegatedContextId === contextId) {
          runningClaimants.add("remote")
        }
      }
      if (durableContextIds.has(contextId)) runningClaimants.add("remote")
      options.remoteContexts?.setCollision(
        contextId,
        collisions.get(contextId) ?? null,
        runningClaimants.size === 1 ? [...runningClaimants][0] : undefined,
      )
    }
    activeCollisions.clear()
    for (const contextId of collisions.keys()) activeCollisions.add(contextId)

    /* An authored context can move one stable id from SSH to local while the
       remote host is down. Retain its remote sessions as history first; do
       not retire, release, or contact that host. This runs in local-only
       reconciliation too, so the local activation is never deferred. */
    for (const state of directories.values()) {
      const config = state.evaluated?.config
      if (
        state.delegatedContextId !== undefined &&
        config?.machine.transport === "local" &&
        config.id === state.delegatedContextId &&
        !collisions.has(config.id)
      ) {
        const suspend = options.remoteContexts?.suspendContext
        if (suspend === undefined) continue
        await suspend(config.id)
        if (stopped) return
        state.delegatedContextId = undefined
      }
    }
    durableOwnershipClaims = options.remoteContexts?.ownershipClaims() ?? []

    for (const entry of found) {
      const state = directories.get(entry.name)!
      const fingerprint = state.fingerprint!
      const target = fingerprint.activation
      const evaluatedConfig =
        state.evaluated?.fingerprint === target
          ? state.evaluated.config
          : undefined
      if (
        state.delegatedContextId !== undefined &&
        state.failed?.fingerprint === target &&
        options.remoteContexts !== undefined
      ) {
        options.remoteContexts.setReloadFailure(
          state.delegatedContextId,
          state.failed.message,
        )
      }
      if (
        state.delegatedContextId !== undefined &&
        evaluatedConfig !== undefined &&
        (evaluatedConfig.machine.transport !== "ssh" ||
        evaluatedConfig.id !== state.delegatedContextId) &&
        !collisions.has(state.delegatedContextId) &&
        !collisions.has(evaluatedConfig.id) &&
        options.remoteContexts !== undefined
      ) {
        if (localOnly) {
          deferredRemoteStates.add(state)
          continue
        }
        if (
          !(await options.remoteContexts.removeContext(
            state.delegatedContextId,
          ))
        ) {
          continue
        }
        if (stopped) return
        state.delegatedContextId = undefined
      }
      if (
        evaluatedConfig?.machine.transport === "ssh" &&
        state.remote === true &&
        options.remoteContexts !== undefined
      ) {
        if (collisions.has(evaluatedConfig.id)) {
          state.ready = undefined
          continue
        }
        if (state.activation !== undefined) {
          await syncDocument(undefined, state)
          if (stopped) return
        }
        if (localOnly) {
          state.ready = undefined
          continue
        }
        try {
          await options.remoteContexts.syncContext({
            directoryName: state.name,
            directory: state.directory,
            contextId: evaluatedConfig.id,
            title: evaluatedConfig.title,
            host: evaluatedConfig.machine.host,
            terminalId: evaluatedConfig.machine.terminal.id,
            fingerprint: fingerprint.whole,
          })
        } catch (error) {
          if (!stopped) {
            options.remoteContexts.setReloadFailure(
              evaluatedConfig.id,
              clampDetail(
                error instanceof Error ? error.message : String(error),
                "The remote context could not be synchronized.",
              ),
            )
          }
          throw error
        }
        if (stopped) return
        options.remoteContexts.setReloadFailure(evaluatedConfig.id, null)
        state.delegatedContextId = evaluatedConfig.id
        state.ready = undefined
        continue
      }
      /* The view rides the WHOLE fingerprint only beside a valid entry
         graph. A view-only edit rebundles without reevaluating code, then
         stands ready with that code; a failed entry or view build keeps the
         previous active pair whole. */
      const activationFingerprint = fingerprint.activation
      const entryIsValid =
        state.evaluated?.fingerprint === activationFingerprint ||
        state.activation?.activationFingerprint === activationFingerprint
      if (entryIsValid) {
        const viewPath = join(state.directory, CONTEXT_VIEW_FILENAME)
        let holdsView: boolean
        try {
          holdsView = (await stat(viewPath)).isFile()
        } catch (error) {
          if (
            typeof error === "object" &&
            error !== null &&
            Reflect.get(error, "code") === "ENOENT"
          ) {
            holdsView = false
          } else {
            state.viewFailed = {
              fingerprint: fingerprint.whole,
              message: clampDetail(
                error instanceof Error ? error.message : String(error),
                "The view could not be inspected.",
              ),
            }
            continue
          }
        }
        const alreadyBuilt = state.views?.some(
          (view) => view.fingerprint === fingerprint.whole,
        )
        if (!holdsView) {
          if (!alreadyBuilt) {
            const views = (state.views ??= [])
            views.push({
              fingerprint: fingerprint.whole,
              activationFingerprint,
              source: null,
            })
          }
          state.viewFailed = undefined
        } else if (
          !alreadyBuilt &&
          state.viewFailed?.fingerprint !== fingerprint.whole
        ) {
          try {
            const source = await buildContextViewModule(viewPath)
            const views = (state.views ??= [])
            views.push({
              fingerprint: fingerprint.whole,
              activationFingerprint,
              source,
            })
            state.viewFailed = undefined
          } catch (error) {
            state.viewFailed = {
              fingerprint: fingerprint.whole,
              message: clampDetail(
                error instanceof Error ? error.message : String(error),
                "The view could not be built.",
              ),
            }
            /* A first activation with no retained receipt starts the valid
               entry behind the established default-view fallback and
               narration. Once a context is active or restored, a broken
               replacement never becomes ready: the old code/view pair
               remains whole until a passing build. */
            if (state.activation === undefined && state.restored === undefined) {
              const views = (state.views ??= [])
              views.push({
                fingerprint: fingerprint.whole,
                activationFingerprint,
                source: null,
              })
            }
          }
        }
      }
      const readyConfig =
        state.evaluated?.fingerprint === activationFingerprint
          ? state.evaluated.config
          : state.activation?.activationFingerprint === activationFingerprint
            ? state.activation.config
            : undefined
      const readyView = state.views?.find(
        (view) =>
          view.fingerprint === fingerprint.whole &&
          view.activationFingerprint === activationFingerprint,
      )
      if (readyConfig !== undefined && readyView !== undefined) {
        state.ready = Object.freeze({
          versionFingerprint: fingerprint.whole,
          activationFingerprint,
          config: readyConfig,
        })
      }
      /* A stale activation is retired by syncDocument's prepared handoff;
         a stale id is handled there too — removal and addition in one pass. */
    }

    /* Reconcile the complete discovery snapshot before retiring anything.
       A directory rename can otherwise look like deletion followed by an
       unrelated addition and briefly tombstone the same declared identity. */
    for (const [name, state] of directories) {
      if (present.has(name)) continue
      const renamed =
        state.delegatedContextId !== undefined &&
        [...directories.entries()].some(
          ([candidateName, candidate]) =>
            present.has(candidateName) &&
            candidate.delegatedContextId === state.delegatedContextId,
        )
      if (
        !renamed &&
        state.delegatedContextId !== undefined &&
        options.remoteContexts !== undefined
      ) {
        if (localOnly) {
          deferredRemoteStates.add(state)
          continue
        }
        if (
          !(await options.remoteContexts.removeContext(
            state.delegatedContextId,
          ))
        ) {
          continue
        }
        if (stopped) return
      }
      directories.delete(name)
      retirements.add(state)
    }

    const reconciledSources = found.map(({ name }) => name)
    const reconciledSourceSet = new Set(reconciledSources)
    for (const claim of durableClaims) {
      if (
        collisions.has(claim.contextId) &&
        !reconciledSourceSet.has(claim.sourceName)
      ) {
        reconciledSources.push(claim.sourceName)
        reconciledSourceSet.add(claim.sourceName)
      }
    }
    if (!localOnly) {
      const localSources = [...directories.values()].flatMap(state => {
        const config = state.evaluated?.fingerprint === state.fingerprint?.activation
          ? state.evaluated?.config
          : undefined
        return present.has(state.name) && config?.machine.transport === "local" && !collisions.has(config.id)
          ? [{ sourceName: state.name, contextId: config.id }]
          : []
      })
      await options.remoteContexts?.reconcileSources(reconciledSources, localSources)
      if (stopped) return
    }
    await syncDocument(
      undefined,
      undefined,
      localOnly ? deferredRemoteStates : undefined,
    )
    for (const state of directories.values()) {
      pruneViewHistory(state)
    }
  }

  const runSingleFlight = (run: () => Promise<void>): Promise<void> => {
    if (stopped) return Promise.resolve()
    if (inFlight !== null) return inFlight
    const complete = run()
    const tracked = complete.finally(() => {
      if (inFlight === tracked) inFlight = null
    })
    inFlight = tracked
    /* A caller still receives the exact rejection. This observer only keeps
       an owned background pass from becoming an unhandled promise before the
       poll owner or shutdown joins it. */
    void tracked.catch(() => undefined)
    return tracked
  }

  const tick = (): Promise<void> => runSingleFlight(() => pass())

  const reconcileBeforeServing = (): Promise<void> => {
    if (beforeServing !== undefined) return beforeServing
    if (stopped) return Promise.resolve()
    if (inFlight !== null) {
      beforeServing = inFlight
      return beforeServing
    }
    let localReady!: () => void
    let localRefused!: (error: unknown) => void
    let localReconciled = false
    beforeServing = new Promise<void>((resolve, reject) => {
      localReady = resolve
      localRefused = reject
    })
    const complete = runSingleFlight(async () => {
      try {
        await pass("local")
        localReconciled = true
        localReady()
      } catch (error) {
        localRefused(error)
        throw error
      }
      if (options.remoteContexts !== undefined) await pass("full")
    })
    void complete.catch((error: unknown) => {
      if (localReconciled && !pollingStarted) {
        pendingReconciliationFailure = error
      }
    })
    return beforeServing
  }

  const schedulePoll = (): void => {
    if (stopped || !pollingStarted || pollIntervalMs === 0) return
    pollTimer = timers.setTimeout(() => {
      observePoll(tick())
    }, pollIntervalMs)
  }

  const observePoll = (poll: Promise<void>): void => {
    void poll.then(
      () => {
        try {
          schedulePoll()
        } catch (error) {
          reportReconciliationFailureSafely(error)
        }
      },
      (error: unknown) => {
        reportReconciliationFailureSafely(error)
        try {
          schedulePoll()
        } catch (schedulingFailure) {
          reportReconciliationFailureSafely(schedulingFailure)
        }
      },
    )
  }

  const startPolling = (): void => {
    if (stopped || pollingStarted || pollIntervalMs === 0) return
    pollingStarted = true
    if (pendingReconciliationFailure !== undefined) {
      reportReconciliationFailureSafely(pendingReconciliationFailure)
      pendingReconciliationFailure = undefined
    }
    if (inFlight === null) {
      schedulePoll()
      return
    }
    observePoll(inFlight)
  }

  const views: ViewStore = {
    get: (contextId, fingerprint) => {
      for (const state of hostedStates()) {
        if (
          state.activation?.config.id !== contextId &&
          state.evaluated?.config.id !== contextId
        ) {
          continue
        }
        const source = state.views?.find(
          (candidate) =>
            candidate.fingerprint === fingerprint && candidate.source !== null,
        )?.source
        if (typeof source === "string") return source
      }
      return undefined
    },
  }

  return {
    reconcileBeforeServing,
    startPolling,
    tick,
    reload: async (contextId, expectedFingerprint, retainedInvocationId) => {
      if (stopped) {
        throw new Error(`The context "${contextId}" is not running.`)
      }
      const state = [...directories.values()].find(
        (candidate) => candidate.activation?.config.id === contextId,
      )
      const active = state?.activation
      if (
        expectedFingerprint !== undefined &&
        active?.versionFingerprint === expectedFingerprint
      ) {
        if (retainedInvocationId !== undefined) {
          return serializePublication(async () => {
            let receipt: ContextReloadReceipt | undefined
            await writer.write((document) => {
              if (
                state?.activation?.versionFingerprint !== expectedFingerprint
              ) {
                throw reloadRefusal(contextId)
              }
              receipt = {
                fingerprint: expectedFingerprint,
                revision: document.revision + 1,
              }
              return withAtomicReloadReceipt(
                document,
                retainedInvocationId,
                receipt,
              )
            })
            return receipt!
          })
        }
        return {
          fingerprint: expectedFingerprint,
          revision: writer.current().revision,
        }
      }
      const ready = state?.ready
      if (
        state === undefined ||
        ready === undefined ||
        ready.versionFingerprint === active?.versionFingerprint ||
        (expectedFingerprint !== undefined &&
          ready.versionFingerprint !== expectedFingerprint)
      ) {
        throw reloadRefusal(contextId)
      }
      const target: ReloadTarget = Object.freeze({
        contextId,
        state,
        directory: state.directory,
        ready,
        retainedInvocationId,
      })
      assertReloadTarget(target)
      const published = await syncDocument(target)
      const installed = target.state.activation
      if (
        installed === undefined ||
        installed.versionFingerprint !== target.ready.versionFingerprint ||
        installed.config !== target.ready.config
      ) {
        throw reloadRefusal(contextId)
      }
      return published.receipt ?? {
        fingerprint: installed.versionFingerprint,
        revision: published.document.revision,
      }
    },
    releaseMachinePin: async (contextId) => {
      if (stopped || options.remoteContexts === undefined) {
        throw new Error(
          `The context "${contextId}" is not held by another machine.`,
        )
      }
      await options.remoteContexts.releaseContext(contextId)
      /* The delegation the released pin stood on. Discovery re-reads the
         definition from here; `state.remote` already follows the entry's
         own transport, so only the delegation is ours to drop. */
      for (const state of directories.values()) {
        if (state.delegatedContextId === contextId) {
          state.delegatedContextId = undefined
        }
      }
      await tick()
    },
    views,
    invokeAction,
    drawContext: (contextId, view) => {
      const activation = activationOf(contextId)
      return makeTendHandle({
        contextId,
        writer,
        inbox: activation?.config.inbox,
        // This invocation must not commit a retired projector after reload.
        revoked: () => activationOf(contextId) !== activation,
      }).draw(view)
    },
    actionTools,
    declaredFacts,
    agentProgram,
    runArrival,
    declaresSessionLifecycle,
    runSessionRemoval,
    runSessionRestore,
    stop: () => {
      if (stopPromise !== undefined) return stopPromise
      stopped = true
      timers.clearTimeout(pollTimer)
      const beginRetirement = () =>
        [...hostedStates()].flatMap((state) => {
          const activation = state.activation
          return activation === undefined
            ? []
            : [activation.retire()]
        })
      /* Retirement synchronously closes admission before returning its
         complete drain. No active handle admits managed work after stop(). */
      beginRetirement()
      stopPromise = (async () => {
        await (inFlight ?? Promise.resolve())
        await publicationTail
        /* An already-admitted publication may have installed a replacement
           while stop drained its queue. Retire that final set before waiting
           for the complete bounded drain. */
        beginRetirement()
        // Scopes retain replaced generations until their actual cleanup ends,
        // including failed drains whose error shutdown must still observe.
        await hostingScope.close()
      })()
      return stopPromise
    },
  }
}
