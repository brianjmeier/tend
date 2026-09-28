import type { LoopHost } from "./loop-host"
import { createManagedWorkScope } from "./managed-work"
import { makeTendHandle, retiredActivationError, type SessionStart } from "../sessions/tend-handle"
import type { StationChangeAuthor, Tend } from "../../../../packages/tend/src/index"
import type { DaemonScope } from "../runtime/daemon-runtime"

export type ContextActivationLifetime = {
  readonly handle: Tend
  /** Internal owner for reads of this activation's authored program catalog. */
  readonly catalogScope: DaemonScope
  /** The same activation's handle, running for the caller an action was
   *  invoked by — what a `contexts.load` from that action is authored as —
   *  and, for a `contexts.start`, bound to the program the person picked. */
  handleFor(actor: StationChangeAuthor, start?: SessionStart): Tend
  /** Install only in the writer's synchronous publication handoff. */
  install(): void
  /** Start the prepared loop after the committed activation pin is saved. */
  start(): void
  /** The complete, idempotent drain of this activation's resources. */
  retire(): Promise<void>
}

/** Construction and start preparation may refuse before publication. Once
 * prepared, the handle, managed scope, and loop have one lifetime owner. */
export const prepareContextActivation = (options: {
  scope: DaemonScope
  contextId: string
  writer: Parameters<typeof makeTendHandle>[0]["writer"]
  sessionVerbs?: Parameters<typeof makeTendHandle>[0]["sessionVerbs"]
  loadContext?: Parameters<typeof makeTendHandle>[0]["loadContext"]
  readContextSource?: Parameters<typeof makeTendHandle>[0]["readContextSource"]
  readContextHistory?: Parameters<typeof makeTendHandle>[0]["readContextHistory"]
  hostContext?: Parameters<typeof makeTendHandle>[0]["hostContext"]
  releaseContext?: Parameters<typeof makeTendHandle>[0]["releaseContext"]
  owned?: Parameters<typeof makeTendHandle>[0]["owned"]
  settings?: Parameters<typeof makeTendHandle>[0]["settings"]
  credentials?: Parameters<typeof makeTendHandle>[0]["credentials"]
  prepareLoop?: (handle: Tend, scope: DaemonScope) => { host: LoopHost; prepareStart(): () => void }
  /** Background work that begins with the started activation and drains
   *  with it — forked on the activation's own scope, never detached. */
  startWork?: (scope: DaemonScope) => void
}): ContextActivationLifetime => {
  let installed = false
  const scope = options.scope.child()
  const managedWork = createManagedWorkScope({ scope, retirementError: retiredActivationError(options.contextId) })
  const handleFor = (actor?: StationChangeAuthor, start?: SessionStart): Tend => makeTendHandle({
    contextId: options.contextId,
    writer: options.writer,
    sessionVerbs: options.sessionVerbs,
    loadContext: options.loadContext,
    readContextSource: options.readContextSource,
    readContextHistory: options.readContextHistory,
    hostContext: options.hostContext,
    releaseContext: options.releaseContext,
    owned: options.owned,
    settings: options.settings,
    credentials: options.credentials,
    revoked: () => !installed || !scope.accepting,
    managedWork,
    actor,
    ...(start === undefined ? {} : { start }),
  })
  const handle = handleFor()
  let loop: ReturnType<NonNullable<typeof options.prepareLoop>> | undefined
  let start: (() => void) | undefined
  try {
    loop = options.prepareLoop?.(handle, scope)
    scope.own(() => loop?.host.stop())
    start = loop?.prepareStart()
  } catch (error) {
    // The parent scope joins this drain; a refused preparation leaves no
    // custody behind for anyone to track.
    void scope.close()
    throw error
  }
  return {
    handle,
    catalogScope: scope,
    handleFor,
    install: () => { installed = true },
    start: () => {
      if (!installed || !scope.accepting) return
      start?.()
      options.startWork?.(scope)
    },
    // scope.close() is memoized before any teardown can reenter retire(), so
    // every caller — including a reentrant teardown — observes one drain.
    retire: () => scope.close(),
  }
}
