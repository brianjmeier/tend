import { Effect } from "effect"
import type { AgentModelCatalog, AgentModelCatalogRow, AgentModelInventory, AgentProgram } from "../../../../packages/tend/src/index"
import { claudeCatalogRequest, claudeCatalogInventoryFromFrame } from "../../../../packages/tend/src/claude-code-transport"
import { codexModelInventory } from "../../../../packages/tend/src/codex-transport"
import { piCatalogExchange } from "../../../../packages/tend/src/pi-transport"
import { catalogUnavailable, ModelCatalogUnavailable } from "../../../../packages/tend/src/transport-helpers"
import type { DaemonScope } from "../runtime/daemon-runtime"
import { withDeadline } from "../runtime/deadline"
import { foreignPromise, ForeignWorkUnjoinedError, sleepOn } from "../runtime/foreign-work"
import type { Report } from "../runtime/report"
import type { Clock, Timers } from "../runtime/timers"
import type { LaunchEnvironment } from "../runtime/launch-environment"
import type { ProgramFileLeases } from "./launch-files"
import { type ProcessGroupSignals } from "./process-groups"
import { MissingSpawnFolder, spawnInFolder, type FolderExists } from "../runtime/spawn-folder"

const REFRESH_MS = 60 * 60 * 1_000
const RETRY_MS = 60 * 1_000
const DISCOVERY_MS = 15_000
const CLOSE_MS = 3_000
const MAX_BYTES = 1024 * 1024
const MAX_ROWS = 512
const FOLDER_LOOK_MS = 1_000
const FOLDER_WAIT_MS = 5 * 60 * 1_000
const STATION_FOLDER = "station folder"
class DiscoveryCleanupFailure extends Error {
  constructor(cause: unknown) { super("Managed model discovery could not retire all owned resources.", { cause }) }
}
const record = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined
const isClaudeStatus = (frame: unknown): boolean => record(frame)?.type === "system"
const label = (value: unknown, max = 200): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max && !/[\x00-\x1f\x7f]/.test(value)

export const opencodeModelRows = (output: string): AgentModelCatalogRow[] => {
  if (!output.endsWith("\n")) throw catalogUnavailable("OpenCode's model list did not end with a newline")
  if (Buffer.byteLength(output) > MAX_BYTES) throw catalogUnavailable("OpenCode's model list was larger than 1 MiB")
  const rows: AgentModelCatalogRow[] = []
  const seen = new Set<string>()
  for (const line of output.slice(0, -1).split("\n")) {
    const value = line.endsWith("\r") ? line.slice(0, -1) : line
    const slash = value.indexOf("/")
    if (slash <= 0 || slash === value.length - 1 || !label(value, 4096) || !label(value.slice(0, slash), 64) || !label(value.slice(slash + 1), 200) || /\s/.test(value)) {
      throw catalogUnavailable(`OpenCode's model line ${rows.length + 1} is not a provider/model route`)
    }
    if (seen.has(value)) throw catalogUnavailable(`OpenCode listed ${value} twice`)
    seen.add(value)
    rows.push({ value, provider: value.slice(0, slash), id: value.slice(slash + 1), name: value.slice(slash + 1) })
    if (rows.length > MAX_ROWS) throw catalogUnavailable(`OpenCode listed more than the ${MAX_ROWS} models a picker holds`)
  }
  if (rows.length === 0) throw catalogUnavailable("OpenCode listed no models")
  return rows
}

type Process = Bun.Subprocess<"pipe", "pipe", "ignore">
type Launch = (command: string[], options: { cwd: string; env: Record<string, string>; stdin: "pipe"; stdout: "pipe"; stderr: "ignore"; detached: true }) => Process
export type ModelDiscoveryIo = {
  readonly spawn: Launch
  readonly groupSignals: ProcessGroupSignals
  readonly timers: Timers
  readonly launchEnvironment: LaunchEnvironment
  readonly files: ProgramFileLeases
  readonly folderExists: FolderExists
}

const programName = (program: AgentProgram): string => program.label ?? program.id
const cancelledDiscovery = (program: AgentProgram) => catalogUnavailable(`${programName(program)}'s model discovery was cancelled`)

const exitReason = (name: string, status: number | null, when: string): string => {
  if (status === null) return `${name} closed its output ${when}`
  if (status === 127) return `${name} was not found on the machine's PATH (exit status 127)`
  if (status === 126) return `${name} could not be executed (exit status 126)`
  return `${name} exited with status ${status} ${when}`
}

const missingFolder = (cwd: string) => catalogUnavailable(new MissingSpawnFolder(cwd, STATION_FOLDER).message)

const stationFolderLanded = async (program: AgentProgram, cwd: string, signal: AbortSignal, io: ModelDiscoveryIo): Promise<void> => {
  for (let waited = 0; !io.folderExists(cwd); waited += FOLDER_LOOK_MS) {
    if (waited >= FOLDER_WAIT_MS) throw missingFolder(cwd)
    await new Promise<void>((resolve, reject) => {
      const cancelled = () => { io.timers.clearTimeout(handle); reject(cancelledDiscovery(program)) }
      const handle = io.timers.setTimeout(() => { signal.removeEventListener("abort", cancelled); resolve() }, FOLDER_LOOK_MS)
      signal.addEventListener("abort", cancelled, { once: true })
    })
  }
}

export const discoverModelInventory = async (
  program: AgentProgram, cwd: string, signal: AbortSignal, io: ModelDiscoveryIo,
): Promise<AgentModelInventory> => {
  if (signal.aborted) throw cancelledDiscovery(program)
  if (program.modelDiscovery === undefined) throw catalogUnavailable(`${programName(program)} declares no model discovery`)
  if (!io.folderExists(cwd)) await stationFolderLanded(program, cwd, signal, io)
  const environment = io.launchEnvironment.variables()
  if (program.files === undefined) return discoverPreparedInventory(program, cwd, signal, io, { environment, files: {} })
  const lease = await io.files.lease(program.files)
  const outcome = await discoverPreparedInventory(program, cwd, signal, io, { environment, files: lease.files }).then(
    inventory => ({ kind: "complete" as const, inventory }),
    (error: unknown) => ({ kind: "failed" as const, error }),
  )
  if (outcome.kind === "failed" && outcome.error instanceof DiscoveryCleanupFailure) throw outcome.error
  try {
    await withDeadline(lease.close(), { ms: CLOSE_MS, timers: io.timers, expired: () => { throw new ForeignWorkUnjoinedError(CLOSE_MS) } })
  }
  catch (error) {
    throw new DiscoveryCleanupFailure(outcome.kind === "failed" ? new AggregateError([outcome.error, error]) : error)
  }
  if (outcome.kind === "failed") throw outcome.error
  return outcome.inventory
}

const discoverPreparedInventory = async (
  program: AgentProgram, cwd: string, signal: AbortSignal, io: ModelDiscoveryIo,
  input: Parameters<NonNullable<AgentProgram["modelDiscovery"]>["command"]>[0],
): Promise<AgentModelInventory> => {
  const { spawn, groupSignals, timers } = io
  const name = programName(program)
  const discovery = program.modelDiscovery
  if (!discovery) throw catalogUnavailable(`${name} declares no model discovery`)
  const { environment } = input
  if (signal.aborted) throw cancelledDiscovery(program)
  const command = discovery.command(input)
  const chosen = discovery.nativeChoice?.({ environment })
  const env = { ...environment, ...command.env }
  if (discovery.protocol === "claude-initialize") {
    delete env.TEND_SOCKET
    delete env.TEND_SESSION_TOKEN
  }
  const child = (() => {
    try {
      return spawnInFolder({ cwd, role: STATION_FOLDER, folderExists: io.folderExists,
        spawn: () => spawn([command.executable, ...command.args], { cwd, env, stdin: "pipe", stdout: "pipe", stderr: "ignore", detached: true }) })
    } catch (error) {
      throw error instanceof MissingSpawnFolder ? missingFolder(cwd) : error
    }
  })()
  let cleanupError: unknown
  const killGroup = () => {
    if (child.exitCode !== null) return
    try { if (child.pid && child.pid > 1) groupSignals.signal(child.pid, "SIGKILL") }
    catch (error) { cleanupError ??= error }
    try { if (child.exitCode === null) child.kill() } catch (error) { cleanupError ??= error }
  }
  let interrupt!: (error: Error) => void
  const interrupted = new Promise<never>((_resolve, reject) => { interrupt = reject })
  const cancelled = () => { killGroup(); interrupt(cancelledDiscovery(program)) }
  signal.addEventListener("abort", cancelled, { once: true })
  if (signal.aborted) cancelled()
  let bytes = 0
  let pending = ""
  const reader = child.stdout.getReader()
  const decoder = new TextDecoder()
  const tooLarge = () => catalogUnavailable(`${name}'s answer was larger than 1 MiB`)
  const endedEarly = async (): Promise<ModelCatalogUnavailable> => {
    const status = await withDeadline(child.exited.then((code): number | null => code), { ms: CLOSE_MS, timers, expired: () => null })
    return catalogUnavailable(exitReason(name, status, "before answering"))
  }
  const exitedAfterAnswering = (status: number) => catalogUnavailable(exitReason(name, status, "after answering"))
  const parsed = (line: string): unknown => {
    try { return JSON.parse(line) }
    catch { throw catalogUnavailable(`${name} answered a line that is not JSON`) }
  }
  const readLine = async (): Promise<string> => {
    for (;;) {
      if (signal.aborted) throw cancelledDiscovery(program)
      const end = pending.indexOf("\n")
      if (end >= 0) { const line = pending.slice(0, end); pending = pending.slice(end + 1); return line.endsWith("\r") ? line.slice(0, -1) : line }
      const chunk = await reader.read()
      if (chunk.done) throw await endedEarly()
      bytes += chunk.value.byteLength
      if (bytes > MAX_BYTES) throw tooLarge()
      pending += decoder.decode(chunk.value, { stream: true })
    }
  }
  const claudeAnswer = async (): Promise<unknown> => {
    for (let count = 0; count < 128; count++) {
      const frame = parsed(await readLine())
      if (!isClaudeStatus(frame)) return frame
    }
    throw catalogUnavailable(`${name} sent 128 status lines without answering Tend's model request`)
  }
  const exchange = (async () => {
      if (discovery.protocol === "pi-rpc") {
        const pi = piCatalogExchange()
        for (const request of pi.requests) child.stdin.write(JSON.stringify(request) + "\n")
        await child.stdin.flush()
        let complete = false
        for (let count = 0; count < 128 && !complete; count++) complete = pi.accept(parsed(await readLine()))
        if (!complete) throw catalogUnavailable(`${name} sent 128 lines without answering both model requests`)
        const inventory = pi.inventory()
        await child.stdin.end()
        for (;;) {
          const chunk = await reader.read()
          if (chunk.done) break
          bytes += chunk.value.byteLength
          if (bytes > MAX_BYTES) throw tooLarge()
        }
        const status = await child.exited
        if (status !== 0) throw exitedAfterAnswering(status)
        if (signal.aborted) throw cancelledDiscovery(program)
        return inventory
      }
      if (discovery.protocol === "claude-initialize") {
        try {
          if (signal.aborted) throw cancelledDiscovery(program)
          child.stdin.write(JSON.stringify(claudeCatalogRequest()) + "\n")
          await child.stdin.flush()
          const inventory = claudeCatalogInventoryFromFrame(await claudeAnswer())
          await child.stdin.end()
          for (;;) {
            if (signal.aborted) throw cancelledDiscovery(program)
            const chunk = await reader.read()
            if (chunk.done) break
            bytes += chunk.value.byteLength
            if (bytes > MAX_BYTES) throw tooLarge()
            pending += decoder.decode(chunk.value, { stream: true })
          }
          if (pending.split("\n").some(line => line.trim() !== "" && !isClaudeStatus(parsed(line)))) throw catalogUnavailable(`${name} wrote more after its model answer`)
          const status = await child.exited
          if (status !== 0) throw exitedAfterAnswering(status)
          if (signal.aborted) throw cancelledDiscovery(program)
          return inventory
        } catch (error) {
          throw error instanceof ModelCatalogUnavailable ? error : catalogUnavailable(`${name}'s model answer could not be read`)
        }
      }
      if (discovery.protocol === "codex-app-server") {
        const write = async (frame: unknown) => { child.stdin.write(JSON.stringify(frame) + "\n"); await child.stdin.flush() }
        const response = async (id: number, method: string): Promise<Record<string, unknown>> => {
          for (;;) {
            const frame = record(parsed(await readLine()))
            if (!frame) throw catalogUnavailable(`${name} answered a line that is not a JSON object`)
            if (frame.method !== undefined && frame.id !== undefined) throw catalogUnavailable(`${name} asked Tend a question during model discovery`)
            if (frame.id !== id) continue
            if (frame.error !== undefined) throw catalogUnavailable(`${name} refused ${method}`)
            const result = record(frame.result)
            if (!result) throw catalogUnavailable(`${name}'s answer to ${method} carried no result`)
            return result
          }
        }
        await write({ id: 1, method: "initialize", params: { clientInfo: { name: "tend", title: "Tend", version: "0" }, capabilities: {} } })
        await response(1, "initialize")
        await write({ method: "initialized" })
        await write({ id: 2, method: "config/read", params: { cwd: "." } })
        const configured = await response(2, "config/read")
        const pages: unknown[] = []
        const cursors = new Set<string>()
        let cursor: string | undefined
        for (let id = 3; id <= 21; id++) {
          await write({ id, method: "model/list", params: { limit: MAX_ROWS, includeHidden: false, ...(cursor === undefined ? {} : { cursor }) } })
          const page = await response(id, "model/list")
          pages.push(page)
          if (page.nextCursor == null) return codexModelInventory(pages, configured)
          if (!label(page.nextCursor, 4096)) throw catalogUnavailable(`${name}'s model list carried an unusable page cursor`)
          if (cursors.has(page.nextCursor)) throw catalogUnavailable(`${name}'s model list repeated a page`)
          cursors.add(page.nextCursor)
          cursor = page.nextCursor
        }
        throw catalogUnavailable(`${name}'s model list ran past 19 pages`)
      }
      if (discovery.protocol === "opencode-models") {
        let output = ""
        for (;;) {
          if (signal.aborted) throw cancelledDiscovery(program)
          const chunk = await reader.read()
          if (chunk.done) break
          bytes += chunk.value.byteLength
          if (bytes > MAX_BYTES) throw tooLarge()
          output += decoder.decode(chunk.value, { stream: true })
        }
        output += decoder.decode()
        const status = await child.exited
        if (status !== 0) throw catalogUnavailable(exitReason(name, status, "while listing models"))
        const rows = opencodeModelRows(output)
        const value = chosen?.model
        const row = rows.find(candidate => candidate.value === value)
        return { rows, ...(value === undefined ? {} : { nativeDefault: { scope: "environment" as const, model: { value, ...(row === undefined ? {} : { name: row.name }) } } }) }
      }
      throw catalogUnavailable(`${name} names a model discovery protocol Tend does not speak`)
  })()
  try {
    return await withDeadline(Promise.race([exchange, interrupted]), { ms: DISCOVERY_MS, timers, expired: () => {
      killGroup()
      throw catalogUnavailable(`${name} did not answer within ${DISCOVERY_MS / 1000} s`)
    } })
  } finally {
    signal.removeEventListener("abort", cancelled)
    killGroup()
    let cancellation: Promise<unknown>
    try { cancellation = Promise.resolve(reader.cancel()) }
    catch (error) { cancellation = Promise.reject(error) }
    try {
      const settled = await withDeadline(Promise.allSettled([cancellation, exchange, child.exited]), {
        ms: CLOSE_MS,
        timers,
        expired: () => { throw new ForeignWorkUnjoinedError(CLOSE_MS) },
      })
      if (settled[2]?.status === "rejected") cleanupError ??= settled[2].reason
    } catch (error) { cleanupError ??= error }
    if (cleanupError !== undefined) throw new DiscoveryCleanupFailure(cleanupError)
  }
}

const withManagedCatalog = (program: AgentProgram, read: NonNullable<AgentProgram["modelCatalog"]>): AgentProgram => {
  const target = Object.create(Object.getPrototypeOf(program)) as AgentProgram
  for (const key of Reflect.ownKeys(program)) {
    const descriptor = Reflect.getOwnPropertyDescriptor(program, key)!
    Object.defineProperty(target, key, { ...descriptor, configurable: true })
  }
  Object.defineProperty(target, "modelCatalog", { value: read, enumerable: true, configurable: true })
  const methods = new WeakMap<Function, Function>()
  return new Proxy(target, {
    get(_target, key) {
      if (key === "modelCatalog") return read
      const value: unknown = Reflect.get(program, key, program)
      if (typeof value !== "function" || key === "constructor") return value
      let bound = methods.get(value)
      if (!bound) { const created = value.bind(program); methods.set(value, created); bound = created }
      return bound
    },
  })
}

export type ModelDiscovery = {
  readonly discover: (program: AgentProgram, cwd: string, signal: AbortSignal) => Promise<AgentModelInventory>
  readonly clock: Pick<Clock, "now">
  readonly timers: Timers
}

export type ModelCatalogShelf = {
  hold(holder: DaemonScope, program: AgentProgram, cwd: string): void
  catalogOf(program: AgentProgram): AgentModelCatalog | undefined
  whyUnlearned(program: AgentProgram): string
}

type ShelfEntry = { catalog?: AgentModelCatalog; failure: string; readonly holders: Set<DaemonScope>; readonly runner: DaemonScope }

const failureReason = (program: AgentProgram, error: unknown): string =>
  error instanceof ModelCatalogUnavailable ? error.reason : `${programName(program)}'s model discovery failed`

export const createModelCatalogShelf = (options: {
  readonly scope: DaemonScope
  readonly discovery: ModelDiscovery
  readonly onChanged: (program: AgentProgram) => void
  readonly report: Report
}): ModelCatalogShelf => {
  const { discovery } = options
  const { timers } = discovery
  const entries = new Map<AgentProgram, ShelfEntry>()
  const learn = (entry: ShelfEntry, program: AgentProgram, cwd: string) => foreignPromise(async (signal): Promise<boolean> => {
    try {
      const inventory = await discovery.discover(program, cwd, signal)
      if (entry.runner.accepting) {
        const { listingFailure, ...offered } = inventory
        entry.catalog = { ...offered, observationCwd: cwd, updatedAt: listingFailure?.cachedAt ?? new Date(discovery.clock.now()).toISOString(), stale: listingFailure !== undefined }
        if (listingFailure !== undefined) options.report(`[tend] ${programName(program)} could not fetch every model listing in ${cwd}, so its picker shows cached models:`, listingFailure.reasons.join("; "))
        entry.failure = `${programName(program)}'s model discovery is answering`
        options.onChanged(program)
      }
      return true
    } catch (error) {
      if (error instanceof DiscoveryCleanupFailure) throw error
      const failure = failureReason(program, error)
      if (entry.runner.accepting && failure !== entry.failure) {
        options.report(`[tend] ${programName(program)}'s model discovery in ${cwd} failed; retrying every minute:`, error instanceof ModelCatalogUnavailable ? failure : error)
      }
      entry.failure = failure
      if (entry.runner.accepting && entry.catalog) {
        entry.catalog = { ...entry.catalog, stale: true }
        options.onChanged(program)
      }
      return false
    }
  }, { boundMs: CLOSE_MS, timers, overrun: "fails" })
  const refresh = (entry: ShelfEntry, program: AgentProgram, cwd: string) => Effect.gen(function* () {
    while (entry.runner.accepting) {
      const isLearned = yield* learn(entry, program, cwd)
      yield* sleepOn(timers, isLearned ? REFRESH_MS : RETRY_MS)
    }
  })
  const started = (program: AgentProgram, cwd: string): ShelfEntry => {
    const entry: ShelfEntry = { failure: `${programName(program)}'s first model discovery has not finished`, holders: new Set(), runner: options.scope.child() }
    entries.set(program, entry)
    entry.runner.runFork(refresh(entry, program, cwd))
    return entry
  }
  const release = (program: AgentProgram, entry: ShelfEntry, holder: DaemonScope) => {
    entry.holders.delete(holder)
    if (entry.holders.size > 0) return
    if (entries.get(program) === entry) entries.delete(program)
    return entry.runner.close()
  }
  return {
    hold: (holder, program, cwd) => {
      if (!options.scope.accepting || !holder.accepting) return
      const entry = entries.get(program) ?? started(program, cwd)
      entry.holders.add(holder)
      holder.own(() => release(program, entry, holder))
    },
    catalogOf: program => entries.get(program)?.catalog,
    whyUnlearned: program => entries.get(program)?.failure ?? `${programName(program)}'s model discovery is not running`,
  }
}

export const prepareManagedModelCatalogs = (
  programs: readonly AgentProgram[], cwd: string, shelf: ModelCatalogShelf,
): { readonly programs: readonly AgentProgram[]; start(scope: DaemonScope): void } => {
  const learned: AgentProgram[] = []
  let owner: DaemonScope | undefined
  const offered = programs.map(program => {
    if (program.modelCatalog !== undefined || program.modelDiscovery === undefined) return program
    learned.push(program)
    return withManagedCatalog(program, async () => {
      if (!owner?.accepting) throw catalogUnavailable("the station is not running")
      const catalog = shelf.catalogOf(program)
      if (catalog === undefined) throw catalogUnavailable(shelf.whyUnlearned(program))
      return catalog
    })
  })
  return { programs: Object.freeze(offered), start: scope => {
    if (owner !== undefined) return
    owner = scope
    for (const program of learned) shelf.hold(scope, program, cwd)
  } }
}
