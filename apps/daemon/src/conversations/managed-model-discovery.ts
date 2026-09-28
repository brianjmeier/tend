/** An activation's optional, no-session model inventory. Only selected
 * programs with a discovery descriptor opt in. The child, refresh fiber and cache retire with
 * that activation; SDK reads only observe the cache. */
import { Effect } from "effect"
import type { AgentModelCatalog, AgentModelCatalogRow, AgentProgram } from "../../../../packages/tend/src/index"
import { claudeCatalogRequest, claudeCatalogRowsFromFrame } from "../../../../packages/tend/src/claude-code-transport"
import type { DaemonScope } from "../runtime/daemon-runtime"
import { withDeadline } from "../runtime/deadline"
import { foreignPromise, ForeignWorkUnjoinedError } from "../runtime/foreign-work"
import { hostProcessGroupSignals, type ProcessGroupSignals } from "./process-groups"

const REFRESH_MS = 60 * 60 * 1_000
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
const launch: Launch = (command, options) => Bun.spawn(command, options)

/** The entire exchange has one deadline and one abort. The child is killed
 * and reaped on every path. A provider's text is only read under a byte cap. */
export const discoverModelRows = async (
  program: AgentProgram, cwd: string, signal: AbortSignal, spawn: Launch = launch,
  groupSignals: ProcessGroupSignals = hostProcessGroupSignals,
): Promise<AgentModelCatalogRow[]> => {
  const discovery = program.modelDiscovery
  if (!discovery) throw unavailable()
  const environment = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === "string"))
  if (signal.aborted) throw unavailable()
  const command = discovery.command({ environment })
  const env = { ...environment, ...command.env }
  if (discovery.protocol === "claude-initialize") {
    /* A catalog read uses the existing program sign-in, never a credential
     * from the daemon or an inherited API-key override. Its ordinary home
     * remains its own. */
    for (const key of ["TEND_SOCKET", "TEND_SESSION_TOKEN", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN",
      "CLAUDE_CODE_OAUTH_TOKEN", "CLAUDE_CODE_OAUTH_REFRESH_TOKEN"]) delete env[key]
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
    return await withDeadline(Promise.race([exchange, interrupted]), { ms: DISCOVERY_MS, expired: () => { killGroup(); throw unavailable() } })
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

export const prepareManagedModelCatalogs = (
  programs: readonly AgentProgram[], selected: readonly AgentProgram[], cwd: string,
  discover: typeof discoverModelRows = discoverModelRows,
): { readonly programs: readonly AgentProgram[]; start(scope: DaemonScope): void } => {
  const caches = new Map<AgentProgram, { catalog?: AgentModelCatalog; attemptedAt?: number }>()
  const selectedSet = new Set(selected)
  let owner: DaemonScope | undefined
  const offered = programs.map(program => {
    if (!selectedSet.has(program) || program.modelCatalog !== undefined || program.modelDiscovery === undefined) return program
    const cache: { catalog?: AgentModelCatalog; attemptedAt?: number } = {}
    caches.set(program, cache)
    return withManagedCatalog(program, async () => {
      if (!owner?.accepting || !cache.catalog) throw unavailable()
      return cache.catalog
    })
  })
  return { programs: Object.freeze(offered), start: scope => {
    if (owner !== undefined) return
    owner = scope
    for (const [program, cache] of caches) scope.runFork(Effect.gen(function* () {
      while (scope.accepting) {
        const elapsed = cache.attemptedAt === undefined ? REFRESH_MS : Date.now() - cache.attemptedAt
        if (elapsed < REFRESH_MS) yield* Effect.sleep(REFRESH_MS - elapsed)
        if (!scope.accepting) return
        cache.attemptedAt = Date.now()
        yield* foreignPromise(async signal => {
          try {
            const rows = await discover(program, cwd, signal)
            if (scope.accepting) cache.catalog = { rows, updatedAt: new Date().toISOString(), stale: false, selectable: true }
          } catch (error) {
            if (error instanceof DiscoveryCleanupFailure) throw error
            if (scope.accepting && cache.catalog) cache.catalog = { ...cache.catalog, stale: true, selectable: false }
          }
        }, { boundMs: CLOSE_MS })
      }
    }))
  } }
}
