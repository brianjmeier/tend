/** A resting program's authored model catalog crosses this boundary as
 * public facts only. Never serialize an authored callback's extra fields,
 * error, endpoint or credentials onto the wire. */

import type { AgentModelCatalog, ConversationAgentInfoAnswer } from "../../../../packages/tend/src/index"
import { Effect, Either, Exit } from "effect"
import { withDeadline } from "../runtime/deadline"
import { foreignPromise } from "../runtime/foreign-work"
import type { DaemonScope } from "../runtime/daemon-runtime"
import type { Report } from "../runtime/report"
import type { Timers } from "../runtime/timers"

const MAX_MODELS = 512
const MAX_NAME = 200
const READ_MS = 3_000
const JOIN_MS = 1_000
const unavailable = () => new Error("The model catalog is unavailable; retry shortly.")

const clean = (value: unknown, limit: number): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= limit && !/[\x00-\x1f\x7f]/.test(value)

const rate = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1_000_000

export const publicModelCatalog = (catalog: AgentModelCatalog, includeMetadata = false): ConversationAgentInfoAnswer => {
  const rows = catalog?.rows
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > MAX_MODELS) throw new Error("The model catalog is unavailable; retry shortly.")
  if (typeof catalog.updatedAt !== "string" || catalog.updatedAt.length > 40 || !Number.isFinite(Date.parse(catalog.updatedAt)) || new Date(catalog.updatedAt).toISOString() !== catalog.updatedAt || typeof catalog.stale !== "boolean" || typeof catalog.selectable !== "boolean") {
    throw new Error("The model catalog is unavailable; retry shortly.")
  }
  const seen = new Set<string>()
  const models = rows.map((row) => {
    if (row === null || typeof row !== "object" || !clean(row.name, MAX_NAME)) {
      throw new Error("The model catalog is unavailable; retry shortly.")
    }
    if (row.provider !== undefined && !clean(row.provider, 64)) throw new Error("The model catalog is unavailable; retry shortly.")
    if (row.id !== undefined && !clean(row.id, MAX_NAME)) throw new Error("The model catalog is unavailable; retry shortly.")
    const legacyRoute = row.provider !== undefined && row.id !== undefined ? `${row.provider}/${row.id}` : undefined
    const value = row.value ?? legacyRoute
    if (!clean(value, 4096) || seen.has(value)) throw new Error("The model catalog is unavailable; retry shortly.")
    seen.add(value)
    const cost = row.cost
    if (cost !== undefined && (!rate(cost.input) || !rate(cost.output))) throw new Error("The model catalog is unavailable; retry shortly.")
    return {
      ...(includeMetadata || row.value !== undefined ? { value, label: row.name } : {}),
      ...(row.provider === undefined ? {} : { provider: row.provider }),
      ...(row.id === undefined ? {} : { id: row.id }), name: row.name,
      ...(cost === undefined ? {} : { cost: { input: cost.input, output: cost.output } }),
      ...(includeMetadata && typeof row.reasoning === "boolean" ? { reasoning: row.reasoning } : {}),
      ...(includeMetadata && row.legacy === true ? { legacy: true } : {}),
      ...(includeMetadata && Number.isSafeInteger(row.contextWindow) && row.contextWindow! > 0 && row.contextWindow! <= 1_000_000_000 ? { contextWindow: row.contextWindow } : {}),
      ...(includeMetadata && Number.isSafeInteger(row.maxTokens) && row.maxTokens! > 0 && row.maxTokens! <= 1_000_000_000 ? { maxTokens: row.maxTokens } : {}),
      ...(includeMetadata && Array.isArray(row.input) && row.input.length > 0 && row.input.length <= 2 && row.input.includes("text") && row.input.every((kind: unknown) => kind === "text" || kind === "image")
        ? { input: [...new Set(row.input)], image: row.input.includes("image") } : {}),
    }
  })
  return { commands: { commands: [] }, models: { models, catalog: { updatedAt: catalog.updatedAt, stale: catalog.stale, selectable: catalog.selectable } }, thinkingLevels: { levels: [] }, stats: null }
}

/** A child scope owns the callback through foreignPromise. The read deadline
 * aborts it and joins for JOIN_MS; an unjoined callback is reported and its
 * late result is fenced. The host retains the entry for this generation until
 * the raw callback settles, so repeated SDK reads cannot restart it. */
export const startRestingModelCatalogRead = (
  owner: DaemonScope,
  read: (input: { readonly signal: AbortSignal }) => Promise<AgentModelCatalog>,
  timers: Timers,
  report: Report,
) => {
  const readScope = owner.child()
  const rawSettled = Promise.withResolvers<void>()
  const outcome = Promise.withResolvers<AgentModelCatalog>()
  void outcome.promise.catch(() => undefined)
  let callbackStarted = false
  let released = false
  let closing: Promise<void> | undefined
  const close = () => {
    if (closing !== undefined) return
    closing = readScope.close()
    void closing.then(
      () => { released = true },
      error => { released = true; report("[tend] model catalog callback did not join after abort:", error) },
    )
  }
  const fiber = readScope.runFork(Effect.either(foreignPromise((signal) => {
    callbackStarted = true
    const pending = Promise.resolve().then(() => {
      if (signal.aborted) throw unavailable()
      return read({ signal })
    })
    void pending.then(() => rawSettled.resolve(), () => rawSettled.resolve())
    return pending
  }, { boundMs: JOIN_MS, timers })))
  fiber.addObserver(exit => {
    if (!callbackStarted) rawSettled.resolve()
    if (Exit.isSuccess(exit) && Either.isRight(exit.value)) outcome.resolve(exit.value.right)
    else outcome.reject(unavailable())
    close()
  })
  const answer = withDeadline(outcome.promise, { ms: READ_MS, timers,
    expired: () => { close(); throw unavailable() } })
  void answer.catch(() => undefined)
  return {
    read: async (includeMetadata = false): Promise<ConversationAgentInfoAnswer> => {
      try { return publicModelCatalog(await answer, includeMetadata) }
      catch { throw unavailable() }
    },
    settled: rawSettled.promise,
    released: () => released,
    abort: close,
  }
}
