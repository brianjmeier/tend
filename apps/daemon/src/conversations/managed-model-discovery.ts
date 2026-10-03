import { Effect } from "effect"
import type { AgentModelCatalog, AgentModelCatalogRow, AgentModelInventory, AgentProgram } from "../../../../packages/tend/src/index"
import { claudeCatalogRequest, claudeCatalogInventoryFromFrame } from "../../../../packages/tend/src/claude-code-transport"
import { codexModelInventory } from "../../../../packages/tend/src/codex-transport"
import { piCatalogExchange } from "../../../../packages/tend/src/pi-transport"
import type { DaemonScope } from "../runtime/daemon-runtime"
import { withDeadline } from "../runtime/deadline"
import { foreignCallback, foreignPromise, ForeignWorkUnjoinedError } from "../runtime/foreign-work"
import type { Clock, Timers } from "../runtime/timers"
import type { ProgramFileLeases } from "./launch-files"
import { type ProcessGroupSignals } from "./process-groups"

const REFRESH_MS = 60 * 60 * 1_000
const RETRY_MS = 60 * 1_000
const DISCOVERY_MS = 15_000
const CLOSE_MS = 3_000
const MAX_BYTES = 1024 * 1024
const MAX_ROWS = 512
const unavailable = () => new Error("The model catalog is unavailable; retry shortly.")
class DiscoveryCleanupFailure extends Error {
  constructor(cause: unknown) { super("Managed model discovery could not retire all owned resources.", { cause }) }
}
const record = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined
const label = (value: unknown, max = 200): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max && !/[\x00-\x1f\x7f]/.test(value)

export const opencodeModelRows = (output: string): AgentModelCatalogRow[] => {
  if (!output.endsWith("\n") || Buffer.byteLength(output) > MAX_BYTES) throw unavailable()
  const rows: AgentModelCatalogRow[] = []
  const seen = new Set<string>()
  for (const line of output.slice(0, -1).split("\n")) {
    const value = line.endsWith("\r") ? line.slice(0, -1) : line
    const slash = value.indexOf("/")
    if (slash <= 0 || slash === value.length - 1 || !label(value, 4096) || !label(value.slice(0, slash), 64) || !label(value.slice(slash + 1), 200) || /\s/.test(value) || seen.has(value)) throw unavailable()
    seen.add(value)
    rows.push({ value, provider: value.slice(0, slash), id: value.slice(slash + 1), name: value.slice(slash + 1) })
    if (rows.length > MAX_ROWS) throw unavailable()
  }
  if (rows.length === 0) throw unavailable()
  return rows
}

type Process = Bun.Subprocess<"pipe", "pipe", "ignore">
type Launch = (command: string[], options: { cwd: string; env: Record<string, string>; stdin: "pipe"; stdout: "pipe"; stderr: "ignore"; detached: true }) => Process
export type ModelDiscoveryIo = {
  readonly spawn: Launch
  readonly groupSignals: ProcessGroupSignals
  readonly timers: Timers
  readonly environment: Readonly<Record<string, string | undefined>>
  readonly files: ProgramFileLeases
}

export const discoverModelInventory = async (
  program: AgentProgram, cwd: string, signal: AbortSignal, io: ModelDiscoveryIo,
): Promise<AgentModelInventory> => {
  if (signal.aborted || program.modelDiscovery === undefined) throw unavailable()
  const environment = Object.freeze(Object.fromEntries(Object.entries(io.environment).filter((entry): entry is [string, string] => typeof entry[1] === "string")))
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
  const discovery = program.modelDiscovery
  if (!discovery) throw unavailable()
  const { environment } = input
  if (signal.aborted) throw unavailable()
  const command = discovery.command(input)
  const chosen = discovery.nativeChoice?.({ environment })
  const env = { ...environment, ...command.env }
  if (discovery.protocol === "claude-initialize") {
    delete env.TEND_SOCKET
    delete env.TEND_SESSION_TOKEN
  }
  const child = spawn([command.executable, ...command.args], { cwd, env, stdin: "pipe", stdout: "pipe", stderr: "ignore", detached: true })
  let cleanupError: unknown
  const killGroup = () => {
    if (child.exitCode !== null) return
    try { if (child.pid && child.pid > 1) groupSignals.signal(child.pid, "SIGKILL") }
    catch (error) { cleanupError ??= error }
    try { if (child.exitCode === null) child.kill() } catch (error) { cleanupError ??= error }
  }
  let interrupt!: (error: Error) => void
  const interrupted = new Promise<never>((_resolve, reject) => { interrupt = reject })
  const cancelled = () => { killGroup(); interrupt(unavailable()) }
  signal.addEventListener("abort", cancelled, { once: true })
  if (signal.aborted) cancelled()
  let bytes = 0
  let pending = ""
  const reader = child.stdout.getReader()
  const decoder = new TextDecoder()
  const readLine = async (): Promise<string> => {
    for (;;) {
      if (signal.aborted) throw unavailable()
      const end = pending.indexOf("\n")
      if (end >= 0) { const line = pending.slice(0, end); pending = pending.slice(end + 1); return line.endsWith("\r") ? line.slice(0, -1) : line }
      const chunk = await reader.read()
      if (chunk.done) throw unavailable()
      bytes += chunk.value.byteLength
      if (bytes > MAX_BYTES) throw unavailable()
      pending += decoder.decode(chunk.value, { stream: true })
    }
  }
  const exchange = (async () => {
      if (discovery.protocol === "pi-rpc") {
        const pi = piCatalogExchange()
        for (const request of pi.requests) child.stdin.write(JSON.stringify(request) + "\n")
        await child.stdin.flush()
        let complete = false
        for (let count = 0; count < 128 && !complete; count++) complete = pi.accept(JSON.parse(await readLine()))
        if (!complete) throw unavailable()
        const inventory = pi.inventory()
        await child.stdin.end()
        for (;;) {
          const chunk = await reader.read()
          if (chunk.done) break
          bytes += chunk.value.byteLength
          if (bytes > MAX_BYTES) throw unavailable()
        }
        if (await child.exited !== 0 || signal.aborted) throw unavailable()
        return inventory
      }
      if (discovery.protocol === "claude-initialize") {
        try {
          if (signal.aborted) throw unavailable()
          child.stdin.write(JSON.stringify(claudeCatalogRequest()) + "\n")
          await child.stdin.flush()
          const inventory = claudeCatalogInventoryFromFrame(JSON.parse(await readLine()))
          await child.stdin.end()
          if (pending !== "") throw unavailable()
          for (;;) {
            if (signal.aborted) throw unavailable()
            const chunk = await reader.read()
            if (chunk.done) break
            bytes += chunk.value.byteLength
            if (bytes > MAX_BYTES || chunk.value.byteLength > 0) throw unavailable()
          }
          if (await child.exited !== 0 || signal.aborted) throw unavailable()
          return inventory
        } catch {
          throw unavailable()
        }
      }
      if (discovery.protocol === "codex-app-server") {
        const write = async (frame: unknown) => { child.stdin.write(JSON.stringify(frame) + "\n"); await child.stdin.flush() }
        const response = async (id: number): Promise<Record<string, unknown>> => {
          for (;;) {
            const frame = record(JSON.parse(await readLine()))
            if (!frame) throw unavailable()
            if (frame.method !== undefined && frame.id !== undefined) throw unavailable()
            if (frame.id !== id) continue
            if (frame.error !== undefined) throw unavailable()
            const result = record(frame.result)
            if (!result) throw unavailable()
            return result
          }
        }
        await write({ id: 1, method: "initialize", params: { clientInfo: { name: "tend", title: "Tend", version: "0" }, capabilities: {} } })
        await response(1)
        await write({ method: "initialized" })
        await write({ id: 2, method: "config/read", params: { cwd: "." } })
        const configured = await response(2)
        const pages: unknown[] = []
        const cursors = new Set<string>()
        let cursor: string | undefined
        for (let id = 3; id <= 21; id++) {
          await write({ id, method: "model/list", params: { limit: MAX_ROWS, includeHidden: false, ...(cursor === undefined ? {} : { cursor }) } })
          const page = await response(id)
          pages.push(page)
          if (page.nextCursor == null) return codexModelInventory(pages, configured)
          if (!label(page.nextCursor, 4096) || cursors.has(page.nextCursor)) throw unavailable()
          cursors.add(page.nextCursor)
          cursor = page.nextCursor
        }
        throw unavailable()
      }
      if (discovery.protocol === "opencode-models") {
        let output = ""
        for (;;) {
          if (signal.aborted) throw unavailable()
          const chunk = await reader.read()
          if (chunk.done) break
          bytes += chunk.value.byteLength
          if (bytes > MAX_BYTES) throw unavailable()
          output += decoder.decode(chunk.value, { stream: true })
        }
        output += decoder.decode()
        if (await child.exited !== 0) throw unavailable()
        const rows = opencodeModelRows(output)
        const value = chosen?.model
        const row = rows.find(candidate => candidate.value === value)
        return { rows, ...(value === undefined ? {} : { nativeDefault: { scope: "environment" as const, model: { value, ...(row === undefined ? {} : { name: row.name }) } } }) }
      }
      throw unavailable()
  })()
  try {
    return await withDeadline(Promise.race([exchange, interrupted]), { ms: DISCOVERY_MS, timers, expired: () => { killGroup(); throw unavailable() } })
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
}

type ShelfEntry = { catalog?: AgentModelCatalog; readonly holders: Set<DaemonScope>; readonly runner: DaemonScope }

export const createModelCatalogShelf = (options: {
  readonly scope: DaemonScope
  readonly discovery: ModelDiscovery
  readonly onChanged: (program: AgentProgram) => void
}): ModelCatalogShelf => {
  const { discovery } = options
  const { timers } = discovery
  const entries = new Map<AgentProgram, ShelfEntry>()
  const wait = (ms: number) => foreignCallback<void>(settle => {
    const handle = timers.setTimeout(() => settle.succeed(undefined), ms)
    return () => timers.clearTimeout(handle)
  })
  const learn = (entry: ShelfEntry, program: AgentProgram, cwd: string) => foreignPromise(async (signal): Promise<boolean> => {
    try {
      const inventory = await discovery.discover(program, cwd, signal)
      if (entry.runner.accepting) {
        entry.catalog = { ...inventory, observationCwd: cwd, updatedAt: new Date(discovery.clock.now()).toISOString(), stale: false, selectable: true }
        options.onChanged(program)
      }
      return true
    } catch (error) {
      if (error instanceof DiscoveryCleanupFailure) throw error
      if (entry.runner.accepting && entry.catalog) {
        entry.catalog = { ...entry.catalog, stale: true, selectable: false }
        options.onChanged(program)
      }
      return false
    }
  }, { boundMs: CLOSE_MS, timers })
  const refresh = (entry: ShelfEntry, program: AgentProgram, cwd: string) => Effect.gen(function* () {
    while (entry.runner.accepting) {
      const isLearned = yield* learn(entry, program, cwd)
      yield* wait(isLearned ? REFRESH_MS : RETRY_MS)
    }
  })
  const started = (program: AgentProgram, cwd: string): ShelfEntry => {
    const entry: ShelfEntry = { holders: new Set(), runner: options.scope.child() }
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
      const catalog = shelf.catalogOf(program)
      if (!owner?.accepting || catalog === undefined) throw unavailable()
      return catalog
    })
  })
  return { programs: Object.freeze(offered), start: scope => {
    if (owner !== undefined) return
    owner = scope
    for (const program of learned) shelf.hold(scope, program, cwd)
  } }
}
