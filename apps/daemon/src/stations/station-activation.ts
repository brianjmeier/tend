import type { LoopHost } from "./loop-host"
import { createManagedWorkScope } from "./managed-work"
import { makeTendHandle, retiredActivationError, type SessionStart } from "../sessions/tend-handle"
import { STATION_CLOSURE, type StationMailRun } from "../sessions/session-mail"
import type { StationChangeAuthor, Tend } from "../../../../packages/tend/src/index"
import type { DaemonScope } from "../runtime/daemon-runtime"

export type StationActivationLifetime = {
  readonly handle: Tend
  /** Internal owner for reads of this activation's authored program catalog. */
  readonly catalogScope: DaemonScope
  /** The same activation's handle, running for the caller an action was
   *  invoked by — what a `stations.load` from that action is authored as,
   *  and what its mail is stamped with — and, for a `stations.start`, bound
   *  to the program the person picked. */
  handleFor(actor: StationChangeAuthor, running: StationMailRun, start?: SessionStart): Tend
  /** Install only in the writer's synchronous publication handoff. */
  install(): void
  /** Start the prepared loop after the committed activation pin is saved. */
  start(): void
  /** The complete, idempotent drain of this activation's resources. */
  retire(): Promise<void>
}

/** Construction and start preparation may refuse before publication. Once
 * prepared, the handle, managed scope, and loop have one lifetime owner. */
export const prepareStationActivation = (options: {
  scope: DaemonScope
  stationId: string
  writer: Parameters<typeof makeTendHandle>[0]["writer"]
  sessionVerbs?: Parameters<typeof makeTendHandle>[0]["sessionVerbs"]
  loadStation?: Parameters<typeof makeTendHandle>[0]["loadStation"]
  readStationSource?: Parameters<typeof makeTendHandle>[0]["readStationSource"]
  readStationHistory?: Parameters<typeof makeTendHandle>[0]["readStationHistory"]
  hostStation?: Parameters<typeof makeTendHandle>[0]["hostStation"]
  releaseStation?: Parameters<typeof makeTendHandle>[0]["releaseStation"]
  listStationActions?: Parameters<typeof makeTendHandle>[0]["listStationActions"]
  readStationCalls?: Parameters<typeof makeTendHandle>[0]["readStationCalls"]
  owned?: Parameters<typeof makeTendHandle>[0]["owned"]
  settings?: Parameters<typeof makeTendHandle>[0]["settings"]
  credentials?: Parameters<typeof makeTendHandle>[0]["credentials"]
  prepareLoop?: (handle: Tend, scope: DaemonScope) => { host: LoopHost; prepareStart(): () => void }
  /** Background work that begins with the started activation and drains
   *  with it — forked on the activation's own scope, never detached. */
  startWork?: (scope: DaemonScope) => void
}): StationActivationLifetime => {
  let installed = false
  const scope = options.scope.child()
  const managedWork = createManagedWorkScope({ scope, retirementError: retiredActivationError(options.stationId) })
  const handleFor = (actor: StationChangeAuthor | undefined, running: StationMailRun, start?: SessionStart): Tend => makeTendHandle({
    stationId: options.stationId,
    writer: options.writer,
    sessionVerbs: options.sessionVerbs,
    loadStation: options.loadStation,
    readStationSource: options.readStationSource,
    readStationHistory: options.readStationHistory,
    hostStation: options.hostStation,
    releaseStation: options.releaseStation,
    listStationActions: options.listStationActions,
    readStationCalls: options.readStationCalls,
    owned: options.owned,
    settings: options.settings,
    credentials: options.credentials,
    revoked: () => !installed || !scope.accepting,
    managedWork,
    actor,
    running,
    ...(start === undefined ? {} : { start }),
  })
  const handle = handleFor(undefined, STATION_CLOSURE)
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
