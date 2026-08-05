/**
 * Hosting (§2): a daemon discovering, running, supervising, and
 * hot-reloading context files. All machinery, never authored.
 *
 * One reconcile pass owns the whole story: walk the contexts root,
 * fingerprint every directory, rebuild what changed, and make the state
 * document say what is true now — in a single write, so the canvas moves
 * from one honest world to the next with nothing torn between them. The
 * pass is single-flight; a poll timer calls it the way a test does, through
 * `tick()`.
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
 *   both directories. When neither runs, the id appears once, the id for a
 *   title.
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
  makeDirectoryFingerprinter,
  type DirectoryFingerprint,
} from "./context-discovery"
import { narrateCondition } from "./condition-narration"
import { buildAndLoadContext } from "./context-build"
import { buildContextViewModule } from "./context-view"
import { MAXIMUM_RECENT_CONTEXT_VIEWS } from "./context-view-surface"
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
  validateCommandInput,
} from "./tend/command-schema"
import { createManagedWorkScope } from "./managed-work"
import { retiredActivationError, toJsonPaint } from "./tend-handle"
import type {
  ContextRecord,
  StateDocument,
  StoredInvocationAnswer,
} from "./state-document"
import type { StateWriter } from "./state-writer"
import { makeTendHandle } from "./tend-handle"
import { parseEvery, type ContextConfig, type ContextProps } from "./tend/index"
import type {
  AdapterRegistryUpdate,
  PreparedAdapterRegistry,
} from "./session-host"
import type { FrameKind } from "./wire-vocabulary"

/** The kinds this reconciler owns on a context's condition list. */
const RECONCILER_KINDS: readonly FrameKind[] = [
  "duplicate-id",
  "reload-failing",
  "context-unavailable",
]

type Activation = {
  /** The entry import graph this code came from. */
  activationFingerprint: string
  /** The whole code/view pair currently published on the snapshot. */
  versionFingerprint: string
  config: ContextConfig
  commandTools: readonly CommandTool[]
  loop: LoopHost | null
  /** The activation's own handle — commands and arrivals run with it. */
  handle: import("./tend/index").Tend
  /** Retires this activation's handle and drains its bounded managed work. */
  retire: () => Promise<void>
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

export type CommandTool = {
  readonly name: string
  readonly description: string
  readonly input: ReturnType<typeof expandToJsonSchema>
}

type DirectoryState = {
  name: string
  directory: string
  entryPath: string
  fingerprint?: DirectoryFingerprint
  evaluated?: { fingerprint: string; config: ContextConfig }
  failed?: { fingerprint: string; message: string }
  activation?: Activation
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
    lease?: import("./tend-handle").MutationLease,
  ): import("./tend-handle").SessionVerbs
  prepareAdapterRegistry(
    update: AdapterRegistryUpdate,
    document: StateDocument,
  ): PreparedAdapterRegistry
  resolveAgent?(
    token: string,
  ): { sessionId: string; contextId: string } | undefined
}

export type ContextHost = {
  /** One reconcile pass. The poll calls this; tests call it directly. */
  tick(): Promise<void>
  /** Amendment 02: activate one context's newest passing whole pair. */
  reload(
    contextId: string,
    expectedFingerprint?: string,
    retainedInvocationId?: string,
  ): Promise<ContextReloadReceipt>
  /** The §8 view store the wire serves — built bundles per fingerprint. */
  views: import("./daemon-server").ViewStore
  /** Run a context's command (§6): validated input in, JSON answer out.
   *  Runs whenever called, mid-loop included — verbs serialize at the
   *  writer, and userland state between closures is the author's to guard. */
  invokeCommand(
    contextId: string,
    commandName: string,
    input: unknown,
    agentToken?: string,
  ): Promise<unknown>
  /** The user's region draw — the same handle implementation without an
   *  activation lease, because app identity survives context reloads. */
  drawContext(contextId: string, view: unknown): Promise<void>
  /** Live commands as tool data. Omit `contextId` for the user's view of all
   *  contexts; pass one for an agent's current owner. */
  commandTools(contextId?: string): CommandTool[]
  /** A running context's declared facts, for move legality (§5). */
  declaredFacts(
    contextId: string,
  ): { machine: string; terminal: string } | undefined
  /** The destination's arrival (§6): runs after a move commits; its
   *  failure lands on the frame, never on the mover. */
  runArrival(
    contextId: string,
    session: { id: string; displayName: string; alive: boolean },
  ): Promise<void>
  stop(): Promise<void>
}

export const startContextHosting = (options: {
  contextsRoot: string
  stateDirectory: string
  writer: StateWriter
  timers?: Timers
  /** 0 disables the poll — the caller drives tick() itself. */
  pollIntervalMs?: number
  /** The session host's surface; absent, session verbs answer not-built. */
  sessions?: SessionWiring
  /** Fault-injection seam for proving loop construction and start
   *  preparation happen before persistence. */
  prepareLoopHost?: (options: LoopHostOptions) => {
    host: LoopHost
    prepareStart(): () => void
  }
}): ContextHost => {
  const { contextsRoot, stateDirectory, writer } = options
  const timers = options.timers ?? realTimers
  const pollIntervalMs = options.pollIntervalMs ?? 500
  const fingerprintDirectory = makeDirectoryFingerprinter()
  const directories = new Map<string, DirectoryState>()
  /** Removed directories remain callable until their document removal and
   *  registry retirement commit as one publication handoff. */
  const retirements = new Set<DirectoryState>()
  /** Retired activations leave the directory map before their bounded managed
   *  cleanup necessarily finishes. Keep those drains reachable so shutdown
   *  can still wait for every activation it owned. */
  const managedRetirements = new Set<Promise<void>>()
  let stopped = false
  let stopPromise: Promise<void> | undefined
  let inFlight: Promise<void> | null = null
  let pollTimer: unknown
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
      }
    }

    const config = ready.config
    /* Parsing is one of the few activation steps that may reject; do it now,
       before the document can be accepted. */
    const everyMs =
      config.loop === undefined ? undefined : parseEvery(config.loop.every)
    let installed = false
    let revoked = false
    let retirement: Promise<void> | undefined
    const managedWork = createManagedWorkScope()
    const handle = makeTendHandle({
      contextId: config.id,
      writer,
      revoked: () => !installed || revoked,
      managedWork,
      sessionVerbs:
        options.sessions === undefined
          ? undefined
          : (lease) => options.sessions!.verbsFor(config.id, lease),
    })
    const preparedLoop =
      config.loop === undefined || everyMs === undefined
        ? null
        : prepareLoopHost({
            contextId: config.id,
            everyMs,
            run: config.loop.run,
            handle,
            writer,
            contextProps: contextProps(config),
            timers,
            deferFirstRun: true,
          })
    /* Capturing the start operation is itself part of preparation. A faulty
       host cannot become an accepted activation merely because construction
       happened to succeed. */
    const startLoop = preparedLoop?.prepareStart()
    const commandTools = Object.entries(config.commands ?? {}).map(
      ([name, command]) => ({
        name: `commands.${config.id}.${name}`,
        description: command.description,
        input: expandToJsonSchema(command.input),
      }),
    )
    const next: Activation = {
      activationFingerprint: ready.activationFingerprint,
      versionFingerprint: ready.versionFingerprint,
      config,
      commandTools,
      loop: preparedLoop?.host ?? null,
      handle,
      retire: () => {
        revoked = true
        if (retirement === undefined) {
          const drain = managedWork.retire(retiredActivationError(config.id))
          retirement = drain
          managedRetirements.add(drain)
          void drain.then(
            () => managedRetirements.delete(drain),
            () => managedRetirements.delete(drain),
          )
        }
        return retirement
      },
    }
    return {
      commit: () => {
        /* Revoke before swapping the pointer: a straggler from the old loop
           cannot paint over the new pair. Registry methods are concrete Map
           updates in SessionHost; all user input was validated above. */
        void current?.retire()
        installed = true
        state.activation = next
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
          void next.loop?.stop()
          return
        }
        startLoop?.()
      },
      drainPrevious: () => {
        /* A hung old run cannot block reload; revocation is the write fence. */
        if (current !== undefined) {
          void Promise.all([
            current.retire(),
            current.loop?.stop() ?? Promise.resolve(),
          ])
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
  ): { machine: string; terminal: string } | undefined => {
    const activation = activationOf(contextId)
    if (activation === undefined) return undefined
    return {
      /* "local" until machines land (§10) — hosting refuses ssh contexts. */
      machine: "local",
      terminal: activation.config.machine.terminal.id,
    }
  }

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

  const invokeCommand = async (
    contextId: string,
    commandName: string,
    input: unknown,
    agentToken?: string,
  ): Promise<unknown> => {
    if (agentToken !== undefined) {
      const identity = options.sessions?.resolveAgent?.(agentToken)
      if (identity === undefined || identity.contextId !== contextId) {
        throw new Error(
          "The Tend session credential cannot reach that procedure.",
        )
      }
    }
    if (stopped) {
      throw new Error(`The context "${contextId}" is not running.`)
    }
    const activation = activationOf(contextId)
    if (activation === undefined) {
      throw new Error(`The context "${contextId}" is not running.`)
    }
    const commands = activation.config.commands
    const command =
      commands !== undefined && Object.hasOwn(commands, commandName)
        ? commands[commandName]
        : undefined
    if (command === undefined) {
      throw new Error(
        `The context "${contextId}" has no command "${commandName}".`,
      )
    }
    const decoded = validateCommandInput(command.input, input ?? {})
    const result = await command.run(
      activation.handle,
      decoded as never,
      contextProps(activation.config)(),
    )
    /* A JSON result (§6): normalized by the same walk a draw takes, so a
       value JSON cannot carry refuses with its path named. */
    return result === undefined ? {} : toJsonPaint(result, "the command result")
  }

  const commandTools = (onlyContextId?: string) => {
    const tools: CommandTool[] = []
    for (const context of writer.current().contexts) {
      if (onlyContextId !== undefined && context.id !== onlyContextId) continue
      const activation = activationOf(context.id)
      if (activation !== undefined) {
        tools.push(...activation.commandTools)
      }
    }
    return tools
  }

  const evaluate = async (state: DirectoryState, fingerprint: string) => {
    try {
      const config = await buildAndLoadContext({
        entryPath: state.entryPath,
        directoryName: state.name,
        stateDirectory,
      })
      /* Scaffolding until machines land (§13): only local machines are
         hosted. An ssh context fails its reload with the reason named,
         rather than quietly running on the wrong computer. */
      if (config.machine.transport !== "local") {
        throw new Error(
          "The context declares an ssh machine; only local({...}) is hosted until machines land.",
        )
      }
      state.evaluated = { fingerprint, config }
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

  type Desired = {
    id: string
    title: string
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

  /**
   * The §6/§11 world, computed without side effects: what the canvas should
   * say, and which activations must change to make it true. The document is
   * written before any loop starts, so a first run always finds its region.
   */
  const computeWorld = (reloadTarget?: ReloadTarget): {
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
          ? state.ready
          : undefined
    const willRunOf = (state: DirectoryState): ContextConfig | undefined =>
      readyToRun(state)?.config ?? state.activation?.config
    const claims = new Map<string, string[]>()
    for (const state of ordered) {
      const config = willRunOf(state)
      if (config !== undefined) {
        claims.set(config.id, [...(claims.get(config.id) ?? []), state.name])
      }
    }
    /* Which ids already have a running claimant — wherever it sorts. A
       colliding placeholder must never shadow the record a running context
       owns: that would replace its title, draw, and sessions with nothing. */
    const runningIds = new Set<string>()
    for (const state of ordered) {
      const runningId = state.activation?.config.id
      if (runningId !== undefined) runningIds.add(runningId)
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

      const claimants = claims.get(willRun.id) ?? []
      const colliding = claimants.length > 1
      const conditions: Array<{ kind: FrameKind; detail: string }> = []
      if (colliding) {
        conditions.push({
          kind: "duplicate-id",
          detail: `Directories ${claimants.join(" and ")} both declare "${willRun.id}".`,
        })
      }
      if (failedCurrent !== undefined && state.activation !== undefined) {
        conditions.push({
          kind: "reload-failing",
          detail: failedCurrent.message,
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
      throw new Error(
        `Directories ${claimants.join(" and ")} both declare "${ready.config.id}".`,
      )
    }
  }

  const publishWorld = async (
    reloadTarget?: ReloadTarget,
  ): Promise<{
    document: StateDocument
    receipt?: ContextReloadReceipt
  }> => {
    if (reloadTarget !== undefined) assertReloadTarget(reloadTarget)
    const { desired, actions, seenIds } = computeWorld(reloadTarget)
    const prepared = actions.map((action) =>
      prepareActivationCommit(action.state, action.ready),
    )
    const retiring = [...retirements]
    const registryUpdate: AdapterRegistryUpdate = {
      removeContextIds: [
        ...retiring.flatMap((state) =>
          state.activation === undefined ? [] : [state.activation.config.id],
        ),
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
          return {
            id: entry.id,
            title: entry.real ? entry.title : (record?.title ?? entry.title),
            draw: record?.draw ?? null,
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
        if (unchanged && prepared.length === 0 && retiring.length === 0) {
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
           but stream subscribers have not seen it yet. Switch every command,
           arrival, adapter and loop lookup in this synchronous handoff. */
        registry?.commit()
        for (const state of retiring) {
          void state.activation?.retire()
          retirements.delete(state)
        }
        for (const activation of prepared) activation.commit()
      },
    )
    for (const activation of prepared) activation.startNext()
    for (const activation of prepared) activation.drainPrevious()
    for (const state of retiring) {
      const activation = state.activation
      if (activation !== undefined) {
        void Promise.all([
          activation.retire(),
          activation.loop?.stop() ?? Promise.resolve(),
        ])
      }
    }
    return { document: published, receipt }
  }

  /* Every publication computes its whole-canvas projection inside this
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
  ): Promise<{ document: StateDocument; receipt?: ContextReloadReceipt }> => {
    return serializePublication(() => publishWorld(reloadTarget))
  }

  const pass = async () => {
    const found = await discoverContextDirectories(contextsRoot)
    const present = new Set(found.map((entry) => entry.name))

    /* Directories that left take their code with them. */
    for (const [name, state] of directories) {
      if (!present.has(name)) {
        directories.delete(name)
        retirements.add(state)
      }
    }

    for (const entry of found) {
      const state = directories.get(entry.name) ?? {
        name: entry.name,
        directory: entry.directory,
        entryPath: entry.entryPath,
      }
      directories.set(entry.name, state)
      state.fingerprint = await fingerprintDirectory(entry.directory)
      const target = state.fingerprint.activation
      const alreadyKnown =
        state.activation?.activationFingerprint === target ||
        state.evaluated?.fingerprint === target ||
        state.failed?.fingerprint === target
      if (!alreadyKnown) {
        await evaluate(state, target)
      }
      /* The view rides the WHOLE fingerprint only beside a valid entry
         graph. A view-only edit rebundles without reevaluating code, then
         stands ready with that code; a failed entry or view build keeps the
         previous active pair whole. */
      const activationFingerprint = state.fingerprint.activation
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
              fingerprint: state.fingerprint.whole,
              message: clampDetail(
                error instanceof Error ? error.message : String(error),
                "The view could not be inspected.",
              ),
            }
            continue
          }
        }
        const alreadyBuilt = state.views?.some(
          (view) => view.fingerprint === state.fingerprint!.whole,
        )
        if (!holdsView) {
          if (!alreadyBuilt) {
            const views = (state.views ??= [])
            views.push({
              fingerprint: state.fingerprint.whole,
              activationFingerprint,
              source: null,
            })
          }
          state.viewFailed = undefined
        } else if (
          !alreadyBuilt &&
          state.viewFailed?.fingerprint !== state.fingerprint.whole
        ) {
          try {
            const source = await buildContextViewModule(viewPath)
            const views = (state.views ??= [])
            views.push({
              fingerprint: state.fingerprint.whole,
              activationFingerprint,
              source,
            })
            state.viewFailed = undefined
          } catch (error) {
            state.viewFailed = {
              fingerprint: state.fingerprint.whole,
              message: clampDetail(
                error instanceof Error ? error.message : String(error),
                "The view could not be built.",
              ),
            }
            /* Boot/restore still activates the current disk state. A view
               that has never built therefore starts the valid entry behind
               the established default-view fallback and narration. Once a
               context is running, a broken replacement never becomes ready:
               the old code/view pair remains whole until a passing build. */
            if (state.activation === undefined) {
              const views = (state.views ??= [])
              views.push({
                fingerprint: state.fingerprint.whole,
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
          view.fingerprint === state.fingerprint!.whole &&
          view.activationFingerprint === activationFingerprint,
      )
      if (readyConfig !== undefined && readyView !== undefined) {
        state.ready = Object.freeze({
          versionFingerprint: state.fingerprint.whole,
          activationFingerprint,
          config: readyConfig,
        })
      }
      /* A stale activation is retired by syncDocument's prepared handoff;
         a stale id is handled there too — removal and addition in one pass. */
    }

    await syncDocument()
    for (const state of directories.values()) pruneViewHistory(state)
  }

  const tick = (): Promise<void> => {
    if (stopped) return Promise.resolve()
    if (inFlight !== null) return inFlight
    inFlight = pass().finally(() => {
      inFlight = null
    })
    return inFlight
  }

  const schedulePoll = () => {
    if (stopped || pollIntervalMs === 0) return
    pollTimer = timers.setTimeout(() => {
      /* A reconcile failure is not caught here on purpose: the walk already
         grants vanished files their grace, so what remains is a real defect,
         and a daemon that limps invisibly is worse than one that dies where
         the probe can see it. */
      void tick().finally(schedulePoll)
    }, pollIntervalMs)
  }
  schedulePoll()

  const views: import("./daemon-server").ViewStore = {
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
    views,
    invokeCommand,
    drawContext: (contextId, view) =>
      makeTendHandle({ contextId, writer }).draw(view),
    commandTools,
    declaredFacts,
    runArrival,
    stop: () => {
      if (stopPromise !== undefined) return stopPromise
      stopped = true
      timers.clearTimeout(pollTimer)
      const beginRetirement = () =>
        [...hostedStates()].flatMap((state) => {
          const activation = state.activation
          return activation === undefined
            ? []
            : [
                activation.retire(),
                activation.loop?.stop() ?? Promise.resolve(),
              ]
        })
      /* Both calls synchronously close admission before returning their
         promises. Nothing already active can start managed work after stop()
         has been called. */
      const initiallyRetiring = beginRetirement()
      stopPromise = (async () => {
        await (inFlight ?? Promise.resolve())
        await publicationTail
        /* An already-admitted publication may have installed a replacement
           while stop drained its queue. Retire that final set before waiting
           for the complete bounded drain. */
        const finallyRetiring = beginRetirement()
        await Promise.all([
          ...initiallyRetiring,
          ...finallyRetiring,
          ...managedRetirements,
        ])
      })()
      return stopPromise
    },
  }
}
