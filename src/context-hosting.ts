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
import { clampDetail, startLoopHost, type LoopHost, type Timers, realTimers } from "./loop-host"
import { validateCommandInput } from "./tend/command-schema"
import { toJsonPaint } from "./tend-handle"
import type { ContextRecord, StateDocument } from "./state-document"
import type { StateWriter } from "./state-writer"
import { makeTendHandle } from "./tend-handle"
import { parseEvery, type ContextConfig, type ContextProps } from "./tend/index"
import type { FrameKind } from "./wire-vocabulary"

/** The kinds this reconciler owns on a context's condition list. */
const RECONCILER_KINDS: readonly FrameKind[] = [
  "duplicate-id",
  "reload-failing",
  "context-unavailable",
]

type Activation = {
  fingerprint: string
  config: ContextConfig
  loop: LoopHost | null
  /** The activation's own handle — commands and arrivals run with it. */
  handle: import("./tend/index").Tend
  /** Retires this activation's handle: a straggler write is refused. */
  revoke: () => void
}

type DirectoryState = {
  name: string
  directory: string
  entryPath: string
  fingerprint?: DirectoryFingerprint
  evaluated?: { fingerprint: string; config: ContextConfig }
  failed?: { fingerprint: string; message: string }
  activation?: Activation
  /** Built views, each paired to the entry graph it was built beside (§8).
   *  History keeps a running activation's bundle serving while a newer
   *  activation is blocked; only a fingerprint published in a snapshot is
   *  ever fetched. A `source: null` entry records a version with no view
   *  file, so an older bundle cannot answer for a deleted view. */
  views?: Array<{
    fingerprint: string
    activationFingerprint: string
    source: string | null
  }>
  viewFailed?: { fingerprint: string; message: string }
}

/** What hosting needs from the session host — wired by the daemon entry,
 *  optional so hosting stands alone under test. */
export type SessionWiring = {
  verbsFor(
    contextId: string,
    lease?: import("./tend-handle").MutationLease,
  ): import("./tend-handle").SessionVerbs
  registerAdapter(contextId: string, terminal: import("./tend/index").Terminal): void
  unregisterAdapter(contextId: string): void
}

export type ContextHost = {
  /** One reconcile pass. The poll calls this; tests call it directly. */
  tick(): Promise<void>
  /** The §8 view store the wire serves — built bundles per fingerprint. */
  views: import("./daemon-server").ViewStore
  /** Run a context's command (§6): validated input in, JSON answer out.
   *  Runs whenever called, mid-loop included — verbs serialize at the
   *  writer, and userland state between closures is the author's to guard. */
  invokeCommand(
    contextId: string,
    commandName: string,
    input: unknown,
  ): Promise<unknown>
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
}): ContextHost => {
  const { contextsRoot, stateDirectory, writer } = options
  const timers = options.timers ?? realTimers
  const pollIntervalMs = options.pollIntervalMs ?? 500
  const fingerprintDirectory = makeDirectoryFingerprinter()
  const directories = new Map<string, DirectoryState>()
  let stopped = false
  let inFlight: Promise<void> | null = null
  let pollTimer: unknown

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

  const activate = (state: DirectoryState, fingerprint: string, config: ContextConfig) => {
    /* Revoke before stop: the old activation's in-flight run may still be
       mid-await, and its handle must refuse the draw it wakes up wanting to
       make — a superseded version's paint never lands over the new one.
       The stop is not awaited so a hung run cannot block reconcile; the
       revocation is what makes that safe. */
    state.activation?.revoke()
    void state.activation?.loop?.stop()
    /* The activation's declared adapter becomes reachable for its sessions —
       and stays remembered by Terminal.id so the sessions outlive the code. */
    options.sessions?.registerAdapter(config.id, config.machine.terminal)
    let revoked = false
    const handle = makeTendHandle({
      contextId: config.id,
      writer,
      revoked: () => revoked,
      sessionVerbs:
        options.sessions === undefined
          ? undefined
          : (lease) => options.sessions!.verbsFor(config.id, lease),
    })
    const loop =
      config.loop === undefined
        ? null
        : startLoopHost({
            contextId: config.id,
            everyMs: parseEvery(config.loop.every),
            run: config.loop.run,
            handle,
            writer,
            contextProps: contextProps(config),
            timers,
          })
    state.activation = {
      fingerprint,
      config,
      loop,
      handle,
      revoke: () => {
        revoked = true
      },
    }
  }

  const activationOf = (contextId: string): Activation | undefined =>
    [...directories.values()].find(
      (state) => state.activation?.config.id === contextId,
    )?.activation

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
  ): Promise<unknown> => {
    const activation = [...directories.values()].find(
      (state) => state.activation?.config.id === contextId,
    )?.activation
    if (activation === undefined) {
      throw new Error(`The context "${contextId}" is not running.`)
    }
    const command = activation.config.commands?.[commandName]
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
  }
  type ActivationAction = {
    state: DirectoryState
    fingerprint: string
    config: ContextConfig
  }

  const viewFor = (
    state: DirectoryState,
    activationFingerprint: string | undefined,
    contextId: string,
  ): Desired["view"] => {
    if (activationFingerprint === undefined) return null
    const versions = state.views ?? []
    for (let index = versions.length - 1; index >= 0; index -= 1) {
      const version = versions[index]!
      if (version.activationFingerprint !== activationFingerprint) continue
      return version.source === null
        ? null
        : {
            href: `/v1/views/${contextId}/${version.fingerprint}`,
            fingerprint: version.fingerprint,
          }
    }
    return null
  }

  const pruneViewHistory = (state: DirectoryState): void => {
    const versions = state.views
    if (versions === undefined || versions.length <= MAXIMUM_RECENT_CONTEXT_VIEWS) {
      return
    }
    const retained = new Set(
      versions.slice(-MAXIMUM_RECENT_CONTEXT_VIEWS),
    )
    /* A collision or failed reload can freeze a running/evaluated entry on
       an older graph. Preserve the newest view paired with each such graph
       in addition to the bounded recent window. */
    for (const activationFingerprint of [
      state.activation?.fingerprint,
      state.evaluated?.fingerprint,
    ]) {
      if (activationFingerprint === undefined) continue
      for (let index = versions.length - 1; index >= 0; index -= 1) {
        const version = versions[index]!
        if (version.activationFingerprint !== activationFingerprint) continue
        retained.add(version)
        break
      }
    }
    state.views = versions.filter((version) => retained.has(version))
  }

  /**
   * The §6/§11 world, computed without side effects: what the canvas should
   * say, and which activations must change to make it true. The document is
   * written before any loop starts, so a first run always finds its region.
   */
  const computeWorld = (): {
    desired: Desired[]
    actions: ActivationAction[]
    seenIds: Set<string>
  } => {
    const ordered = [...directories.values()].sort((left, right) =>
      left.name.localeCompare(right.name),
    )

    /* Who claims which id, as the world on disk intends it now. */
    const willRunOf = (state: DirectoryState): ContextConfig | undefined => {
      const evaluatedCurrent =
        state.evaluated?.fingerprint === state.fingerprint?.activation
          ? state.evaluated
          : undefined
      return evaluatedCurrent?.config ?? state.activation?.config
    }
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
      const evaluatedCurrent =
        state.evaluated?.fingerprint === current.activation
          ? state.evaluated
          : undefined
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
            view: viewFor(state, state.activation.fingerprint, running.id),
          })
        }
        continue
      }

      if (
        evaluatedCurrent !== undefined &&
        state.activation?.fingerprint !== evaluatedCurrent.fingerprint
      ) {
        actions.push({
          state,
          fingerprint: evaluatedCurrent.fingerprint,
          config: evaluatedCurrent.config,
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
            evaluatedCurrent?.fingerprint ?? state.activation?.fingerprint,
            willRun.id,
          ),
        })
      }
    }
    return { desired, actions, seenIds }
  }

  const syncDocument = async () => {
    const { desired, actions, seenIds } = computeWorld()

    await writer.write((document: StateDocument): StateDocument => {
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
      return unchanged ? document : { ...document, contexts: next }
    })

    /* Only now, with every region standing in the document, do loops move:
       a first run that draws immediately finds its context on the canvas. */
    for (const action of actions) {
      activate(action.state, action.fingerprint, action.config)
    }
  }

  const pass = async () => {
    const found = await discoverContextDirectories(contextsRoot)
    const present = new Set(found.map((entry) => entry.name))

    /* Directories that left take their code with them. */
    for (const [name, state] of directories) {
      if (!present.has(name)) {
        state.activation?.revoke()
        void state.activation?.loop?.stop()
        if (state.activation !== undefined) {
          options.sessions?.unregisterAdapter(state.activation.config.id)
        }
        directories.delete(name)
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
        state.activation?.fingerprint === target ||
        state.evaluated?.fingerprint === target ||
        state.failed?.fingerprint === target
      if (!alreadyKnown) {
        await evaluate(state, target)
      }
      /* The view rides the WHOLE fingerprint only beside a valid entry
         graph. A view-only edit therefore rebundles without activation; a
         failed activation keeps its previous code+view pair whole until the
         entry passes. A failed view build likewise keeps the last bundle. */
      const activationFingerprint = state.fingerprint.activation
      const entryIsValid =
        state.evaluated?.fingerprint === activationFingerprint ||
        state.activation?.fingerprint === activationFingerprint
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
          }
        }
      }
      /* A stale activation is stopped inside syncDocument's activate();
         a stale id is handled there too — removal and addition in one pass. */
    }

    await syncDocument()
    for (const state of directories.values()) pruneViewHistory(state)
  }

  const tick = (): Promise<void> => {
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
      for (const state of directories.values()) {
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
    views,
    invokeCommand,
    declaredFacts,
    runArrival,
    stop: async () => {
      stopped = true
      timers.clearTimeout(pollTimer)
      await (inFlight ?? Promise.resolve())
      /* Drain every loop before answering: after stop() resolves, hosting
         writes nothing — which is what lets the caller close the writer. */
      await Promise.all(
        [...directories.values()].map(
          (state) => state.activation?.loop?.stop() ?? Promise.resolve(),
        ),
      )
    },
  }
}
