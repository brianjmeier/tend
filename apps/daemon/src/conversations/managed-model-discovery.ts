/** A machine's no-session model inventory. Every offered program with a
 * discovery descriptor is learned once per machine, while an activation
 * offering it runs; SDK reads only observe the cache. */
import { Effect } from "effect"
import type { AgentModelCatalog, AgentModelCatalogRow, AgentProgram } from "../../../../packages/tend/src/index"
import { claudeCatalogRequest, claudeCatalogRowsFromFrame } from "../../../../packages/tend/src/claude-code-transport"
import type { DaemonScope } from "../runtime/daemon-runtime"
import { withDeadline } from "../runtime/deadline"
import { foreignCallback, foreignPromise, ForeignWorkUnjoinedError } from "../runtime/foreign-work"
import type { Clock, Timers } from "../runtime/timers"
import { type ProcessGroupSignals } from "./process-groups"

const REFRESH_MS = 60 * 60 * 1_000
const RETRY_MS = 60 * 1_000
const DISCOVERY_MS = 15_000
const CLOSE_MS = 3_000
const MAX_BYTES = 1024 * 1024
const MAX_ROWS = 512
const unavailable = () => new Error("The model catalog is unavailable; retry shortly.")
class DiscoveryCleanupFailure extends Error {
  constructor(cause: unknown) { super("Managed model discovery could not fully join its child and exchange.", { cause }) }
}
const record = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined
const label = (value: unknown, max = 200): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max && !/[\x00-\x1f\x7f]/.test(value)

/** Codex's `model/list` already filters account availability. Its `id` is
 * the selectable preset (which can differ from `model`, the underlying slug).
 * Requesting hidden models would make the result unlike its ordinary picker. */
export const codexModelRows = (pages: readonly unknown[]): AgentModelCatalogRow[] => {
  const rows: AgentModelCatalogRow[] = []
  const seen = new Set<string>()
  for (const page of pages) {
    const data = record(page)?.data
    if (!Array.isArray(data)) throw unavailable()
    for (const raw of data) {
      const model = record(raw)
      if (!model || model.hidden === true) continue
      if (!label(model.id, 4096) || !label(model.displayName) || seen.has(model.id)) throw unavailable()
      seen.add(model.id)
      const input = Array.isArray(model.inputModalities) ? model.inputModalities.filter(kind => kind === "text" || kind === "image") : []
      rows.push({ value: model.id, name: model.displayName,
        ...(label(model.upgrade, 4096) || record(model.upgradeInfo) ? { legacy: true } : {}),
        ...(input.includes("text") ? { input: [...new Set(input)] as ("text" | "image")[] } : {}) })
      if (rows.length > MAX_ROWS) throw unavailable()
    }
  }
  if (rows.length === 0) throw unavailable()
  return rows
}

/** `opencode models` prints the exact currently available values, one per
 * line. It has no structured cost or lifecycle metadata, so invent none. */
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
}

/** The entire exchange has one deadline and one abort. The child is killed
 * and reaped on every path. A provider's text is only read under a byte cap. */
export const discoverModelRows = async (
  program: AgentProgram, cwd: string, signal: AbortSignal, io: ModelDiscoveryIo,
): Promise<AgentModelCatalogRow[]> => {
  const { spawn, groupSignals, timers } = io
  const discovery = program.modelDiscovery
  if (!discovery) throw unavailable()
  const environment = Object.fromEntries(Object.entries(io.environment).filter((entry): entry is [string, string] => typeof entry[1] === "string"))
  if (signal.aborted) throw unavailable()
  const command = discovery.command({ environment })
  const env = { ...environment, ...command.env }
  if (discovery.protocol === "claude-initialize") {
    /* Keep the same provider authentication the launched program inherits.
     * The discovery child has no Tend session, so it must not inherit that
     * credential even if one reached the daemon's environment. */
    delete env.TEND_SOCKET
    delete env.TEND_SESSION_TOKEN
  }
  const child = spawn([command.executable, ...command.args], { cwd, env, stdin: "pipe", stdout: "pipe", stderr: "ignore", detached: true })
  let cleanupError: unknown
  const killGroup = () => {
    // A completed child no longer owns its PID. Never signal that raw group
    // number after exit: the OS may already have reused it.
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
      if (discovery.protocol === "claude-initialize") {
        try {
          if (signal.aborted) throw unavailable()
          child.stdin.write(JSON.stringify(claudeCatalogRequest()) + "\n")
          await child.stdin.flush()
          const rows = claudeCatalogRowsFromFrame(JSON.parse(await readLine()))
          await child.stdin.end()
          /* A no-prompt exchange has exactly one output frame. Join EOF and
           * child exit before returning rows to the activation cache. */
          if (pending !== "") throw unavailable()
          for (;;) {
            if (signal.aborted) throw unavailable()
            const chunk = await reader.read()
            if (chunk.done) break
            bytes += chunk.value.byteLength
            if (bytes > MAX_BYTES || chunk.value.byteLength > 0) throw unavailable()
          }
          if (await child.exited !== 0 || signal.aborted) throw unavailable()
          return rows
        } catch {
          /* Neither the child's output nor a pipe error may carry a
           * credential or raw provider payload into the SDK read. */
          throw unavailable()
        }
      }
      if (discovery.protocol === "codex-app-server") {
        const write = async (frame: unknown) => { child.stdin.write(JSON.stringify(frame) + "\n"); await child.stdin.flush() }
        const response = async (id: number): Promise<Record<string, unknown>> => {
          for (;;) {
            const frame = record(JSON.parse(await readLine()))
            if (!frame) throw unavailable()
            // A no-prompt catalog connection has no server requests to serve.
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
        const pages: unknown[] = []
        const cursors = new Set<string>()
        let cursor: string | undefined
        for (let id = 2; id <= 20; id++) {
          await write({ id, method: "model/list", params: { limit: MAX_ROWS, includeHidden: false, ...(cursor === undefined ? {} : { cursor }) } })
          const page = await response(id)
          pages.push(page)
          if (page.nextCursor == null) return codexModelRows(pages)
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
        return opencodeModelRows(output)
      }
      throw unavailable()
  })()
  try {
    return await withDeadline(Promise.race([exchange, interrupted]), { ms: DISCOVERY_MS, timers, expired: () => { killGroup(); throw unavailable() } })
  } finally {
    signal.removeEventListener("abort", cancelled)
    killGroup()
    // Cancel first to unblock an outstanding read. Join cancellation, the
    // exchange, and process exit together: none may extend activation drain.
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
      // A rejected cancel after a killed pipe is an acknowledgement; the
      // exchange's primary error remains the result of discovery itself.
    } catch (error) { cleanupError ??= error }
    if (cleanupError !== undefined) throw new DiscoveryCleanupFailure(cleanupError)
  }
}

/** Add the activation's read without flattening an authored instance. All
 * getters and methods still execute with the original program as `this`,
 * including classes whose methods use private fields. */
const withManagedCatalog = (program: AgentProgram, read: NonNullable<AgentProgram["modelCatalog"]>): AgentProgram => {
  const target = Object.create(Object.getPrototypeOf(program)) as AgentProgram
  for (const key of Reflect.ownKeys(program)) {
    const descriptor = Reflect.getOwnPropertyDescriptor(program, key)!
    // The fresh target may answer methods bound to the authored instance.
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

/** What a machine learns its programs' models with: the no-prompt exchange,
 * the clock a learned catalog is stamped by, and the timers its refreshes
 * wait on. */
export type ModelDiscovery = {
  readonly discover: (program: AgentProgram, cwd: string, signal: AbortSignal) => Promise<AgentModelCatalogRow[]>
  readonly clock: Clock
  readonly timers: Timers
}

/** The machine's resting catalogs, one per offered program and shared by
 * every activation that offers it — so a shipped peer no station declares
 * is still known at rest, asked once however many stations offer it. */
export type ModelCatalogShelf = {
  /** Keep `program`'s catalog learned while `holder` accepts; the first
   * holder's directory is where its program is asked. */
  hold(holder: DaemonScope, program: AgentProgram, cwd: string): void
  catalogOf(program: AgentProgram): AgentModelCatalog | undefined
}

type ShelfEntry = { catalog?: AgentModelCatalog; readonly holders: Set<DaemonScope>; readonly runner: DaemonScope }

export const createModelCatalogShelf = (options: {
  readonly scope: DaemonScope
  readonly discovery: ModelDiscovery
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
      const rows = await discovery.discover(program, cwd, signal)
      if (entry.runner.accepting) entry.catalog = { rows, updatedAt: new Date(discovery.clock.now()).toISOString(), stale: false, selectable: true }
      return true
    } catch (error) {
      if (error instanceof DiscoveryCleanupFailure) throw error
      if (entry.runner.accepting && entry.catalog) entry.catalog = { ...entry.catalog, stale: true, selectable: false }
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

/** Every offered program that can describe its models without a
 * conversation reads its catalog from the machine's shelf. SDK reads only
 * observe it; the activation holds it while it runs. */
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
