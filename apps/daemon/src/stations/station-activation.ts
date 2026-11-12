import type { LoopHost } from "./loop-host"
import { createManagedWorkScope } from "./managed-work"
import { makeTendHandle, retiredActivationError, type SessionStart } from "../sessions/tend-handle"
import { STATION_CLOSURE, type StationMailRun } from "../sessions/session-mail"
import type { StationChangeAuthor, Tend } from "../../../../packages/tend/src/index"
import type { DaemonScope } from "../runtime/daemon-runtime"
import type { MemoryAdmission } from "../machines/memory-admission"
import type { MemoryListing } from "../../../../packages/tend/src/index"
import { tendiesOfRole } from "../state/tendies"

/** What a station activation reads and asks of its machine's memory; its
 *  asks leave the line when the activation retires. */
export type StationMemoryPort = {
  readonly machines: () => Promise<MemoryListing>
  readonly admission: MemoryAdmission
}

let activations = 0

export type StationActivationLifetime = {
  readonly handle: Tend
  readonly signal: AbortSignal
  readonly catalogScope: DaemonScope
  handleFor(actor: StationChangeAuthor, running: StationMailRun, start?: SessionStart): Tend
  install(): void
  start(): void
  retireManagedWork(): Promise<void>
  retire(): Promise<void>
}

export const prepareStationActivation = (options: {
  scope: DaemonScope
  stationId: string
  writer: Parameters<typeof makeTendHandle>[0]["writer"]
  sessionVerbs?: Parameters<typeof makeTendHandle>[0]["sessionVerbs"]
  loadStation?: Parameters<typeof makeTendHandle>[0]["loadStation"]
  readStationSource?: Parameters<typeof makeTendHandle>[0]["readStationSource"]
  readStationHistory?: Parameters<typeof makeTendHandle>[0]["readStationHistory"]
  readUpdateStatus?: Parameters<typeof makeTendHandle>[0]["readUpdateStatus"]
  requestUpdate?: Parameters<typeof makeTendHandle>[0]["requestUpdate"]
  reports?: Parameters<typeof makeTendHandle>[0]["reports"]
  readLogGroups?: Parameters<typeof makeTendHandle>[0]["readLogGroups"]
  readStationHealth?: Parameters<typeof makeTendHandle>[0]["readStationHealth"]
  isolate?: Parameters<typeof makeTendHandle>[0]["isolate"]
  memory?: StationMemoryPort
  hostStation?: Parameters<typeof makeTendHandle>[0]["hostStation"]
  releaseStation?: Parameters<typeof makeTendHandle>[0]["releaseStation"]
  listStationActions?: Parameters<typeof makeTendHandle>[0]["listStationActions"]
  readStationCalls?: Parameters<typeof makeTendHandle>[0]["readStationCalls"]
  invokeOnBehalf?: Parameters<typeof makeTendHandle>[0]["invokeOnBehalf"]
  checkOnBehalf?: Parameters<typeof makeTendHandle>[0]["checkOnBehalf"]
  owned?: Parameters<typeof makeTendHandle>[0]["owned"]
  settings?: Parameters<typeof makeTendHandle>[0]["settings"]
  credentials?: Parameters<typeof makeTendHandle>[0]["credentials"]
  prepareLoop?: (handle: Tend, scope: DaemonScope) => { host: LoopHost; prepareStart(): () => void }
  startWork?: (scope: DaemonScope, handle: Tend) => void
}): StationActivationLifetime => {
  let installed = false
  const retiring = new AbortController()
  const scope = options.scope.child(() => retiring.abort(retiredActivationError(options.stationId)))
  const managedWork = createManagedWorkScope({ scope, retirementError: retiredActivationError(options.stationId) })
  const memoryOwner = `${options.stationId}#${String(++activations)}`
  const memory = options.memory
  if (memory !== undefined) scope.own(() => { memory.admission.retire(memoryOwner) })
  const stationMemory: Tend["memory"] | undefined = memory === undefined ? undefined : {
    machines: () => memory.machines(),
    ask: (input) => memory.admission.ask({ key: input.key, bytes: input.bytes, owner: memoryOwner, by: "automatic" }),
    settle: async (input) => { memory.admission.settle(memoryOwner, input.key) },
    withdraw: async (input) => { memory.admission.withdraw(memoryOwner, input.key) },
    ahead: async (input) => {
      const own = tendiesOfRole(options.writer.current(), options.stationId).some((session) => session.id === input.session)
      if (!own) throw new Error(`The session "${input.session}" is not in the station "${options.stationId}"; a station moves only its own starts ahead.`)
      memory.admission.ahead(input.session)
    },
  }
  const handleFor = (actor: StationChangeAuthor | undefined, running: StationMailRun, start?: SessionStart): Tend => makeTendHandle({
    stationId: options.stationId,
    writer: options.writer,
    sessionVerbs: options.sessionVerbs,
    loadStation: options.loadStation,
    readStationSource: options.readStationSource,
    readStationHistory: options.readStationHistory,
    readUpdateStatus: options.readUpdateStatus,
    requestUpdate: options.requestUpdate,
    reports: options.reports,
    readLogGroups: options.readLogGroups,
    readStationHealth: options.readStationHealth,
    isolate: options.isolate,
    ...(stationMemory === undefined ? {} : { memory: stationMemory }),
    hostStation: options.hostStation,
    releaseStation: options.releaseStation,
    listStationActions: options.listStationActions,
    readStationCalls: options.readStationCalls,
    invokeOnBehalf: options.invokeOnBehalf,
    checkOnBehalf: options.checkOnBehalf,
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
    void scope.close()
    throw error
  }
  return {
    handle,
    signal: retiring.signal,
    catalogScope: scope,
    handleFor,
    install: () => { installed = true },
    start: () => {
      if (!installed || !scope.accepting) return
      start?.()
      options.startWork?.(scope, handle)
    },
    retireManagedWork: () => managedWork.retire(retiredActivationError(options.stationId)),
    retire: () => scope.close(),
  }
}
