
import type { AgentModelCatalog, ConversationAgentInfoAnswer } from "../../../../packages/tend/src/index"
import { catalogUnavailable, ModelCatalogUnavailable } from "../../../../packages/tend/src/transport-helpers"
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

const clean = (value: unknown, limit: number): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= limit && !/[\x00-\x1f\x7f]/.test(value)

const rate = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1_000_000

export const publicModelCatalog = (catalog: AgentModelCatalog, includeMetadata = false): ConversationAgentInfoAnswer => {
  const rows = catalog?.rows
  if (!Array.isArray(rows)) throw catalogUnavailable("the catalog carries no list of models")
  if (rows.length === 0) throw catalogUnavailable("the catalog lists no models")
  if (rows.length > MAX_MODELS) throw catalogUnavailable(`the catalog lists ${rows.length} models, more than the ${MAX_MODELS} a picker holds`)
  if (typeof catalog.updatedAt !== "string" || catalog.updatedAt.length > 40 || !Number.isFinite(Date.parse(catalog.updatedAt)) || new Date(catalog.updatedAt).toISOString() !== catalog.updatedAt || typeof catalog.stale !== "boolean") {
    throw catalogUnavailable("the catalog carries no valid update time and freshness")
  }
  const seen = new Set<string>()
  const models = rows.map((row, index) => {
    const ordinal = `the catalog's model ${index + 1}`
    if (row === null || typeof row !== "object" || !clean(row.name, MAX_NAME)) throw catalogUnavailable(`${ordinal} has no usable name`)
    if (row.provider !== undefined && !clean(row.provider, 64)) throw catalogUnavailable(`${ordinal} has an unusable provider`)
    if (row.id !== undefined && !clean(row.id, MAX_NAME)) throw catalogUnavailable(`${ordinal} has an unusable id`)
    const legacyRoute = row.provider !== undefined && row.id !== undefined ? `${row.provider}/${row.id}` : undefined
    const value = row.value ?? legacyRoute
    if (!clean(value, 4096)) throw catalogUnavailable(`${ordinal} has no usable value`)
    if (row.resolves !== undefined && !clean(row.resolves, 4096)) throw catalogUnavailable(`${ordinal} resolves to an unusable id`)
    if (seen.has(value)) throw catalogUnavailable(`the catalog lists ${value} twice`)
    seen.add(value)
    const cost = row.cost
    if (cost !== undefined && (!rate(cost.input) || !rate(cost.output))) throw catalogUnavailable(`${ordinal} has an unusable cost`)
    return {
      ...(includeMetadata || row.value !== undefined ? { value, label: row.name } : {}),
      ...(row.provider === undefined ? {} : { provider: row.provider }),
      ...(row.id === undefined ? {} : { id: row.id }), name: row.name,
      ...(row.resolves === undefined ? {} : { resolves: row.resolves }),
      ...(cost === undefined ? {} : { cost: { input: cost.input, output: cost.output } }),
      ...(includeMetadata && typeof row.reasoning === "boolean" ? { reasoning: row.reasoning } : {}),
      ...(includeMetadata && row.legacy === true ? { legacy: true } : {}),
      ...(includeMetadata && Number.isSafeInteger(row.contextWindow) && row.contextWindow! > 0 && row.contextWindow! <= 1_000_000_000 ? { contextWindow: row.contextWindow } : {}),
      ...(includeMetadata && Number.isSafeInteger(row.maxTokens) && row.maxTokens! > 0 && row.maxTokens! <= 1_000_000_000 ? { maxTokens: row.maxTokens } : {}),
      ...(includeMetadata && Array.isArray(row.input) && row.input.length > 0 && row.input.length <= 2 && row.input.includes("text") && row.input.every((kind: unknown) => kind === "text" || kind === "image")
        ? { input: [...new Set(row.input)], image: row.input.includes("image") } : {}),
    }
  })
  const native = catalog.nativeDefault
  if (native !== undefined) {
    if (native.scope !== "environment" && native.scope !== "workspace") throw catalogUnavailable("the catalog's default has no known scope")
    if (native.model !== undefined && (!clean(native.model.value, 4096) || native.model.name !== undefined && !clean(native.model.name, MAX_NAME))) throw catalogUnavailable("the catalog's default model is unusable")
    if (native.effort !== undefined && !clean(native.effort, 80)) throw catalogUnavailable("the catalog's default effort is unusable")
  }
  const aliases = catalog.aliases
  if (aliases !== undefined && (aliases.scope !== "environment" && aliases.scope !== "workspace" || !Array.isArray(aliases.rows) || aliases.rows.length > MAX_MODELS || aliases.rows.some(alias => !clean(alias.value, 4096) || !clean(alias.name, MAX_NAME)))) throw catalogUnavailable("the catalog's aliases are unusable")
  const publicAliases = aliases === undefined ? undefined : { scope: aliases.scope, rows: aliases.rows.map(alias => ({ value: alias.value, name: alias.name })) }
  const nativeDefault = native === undefined ? {} : { nativeDefault: {
    scope: native.scope,
    ...(native.model === undefined ? {} : { model: { value: native.model.value, ...(native.model.name === undefined ? {} : { name: native.model.name }) } }),
    ...(native.effort === undefined ? {} : { effort: native.effort }),
  } }
  return { commands: { commands: [] }, models: { models, catalog: { updatedAt: catalog.updatedAt, stale: catalog.stale, ...(includeMetadata ? nativeDefault : {}), ...(includeMetadata && publicAliases !== undefined ? { aliases: publicAliases } : {}) } }, thinkingLevels: { levels: [] }, stats: null }
}

const refusalOf = (label: string, error: unknown): ModelCatalogUnavailable =>
  error instanceof ModelCatalogUnavailable ? error : catalogUnavailable(`${label}'s model catalog read failed`)

export const startRestingModelCatalogRead = (
  owner: DaemonScope,
  label: string,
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
      if (signal.aborted) throw catalogUnavailable(`${label}'s model catalog read was stopped before it began`)
      return read({ signal })
    })
    void pending.then(() => rawSettled.resolve(), () => rawSettled.resolve())
    return pending
  }, { boundMs: JOIN_MS, timers, overrun: "fails" })))
  fiber.addObserver(exit => {
    if (!callbackStarted) rawSettled.resolve()
    if (Exit.isFailure(exit)) outcome.reject(catalogUnavailable(`${label}'s model catalog read was stopped`))
    else if (Either.isLeft(exit.value)) outcome.reject(exit.value.left)
    else outcome.resolve(exit.value.right)
    close()
  })
  const answer = withDeadline(outcome.promise, { ms: READ_MS, timers,
    expired: () => { close(); throw catalogUnavailable(`${label}'s model catalog took longer than ${READ_MS / 1000} s to read`) } })
  void answer.catch(() => undefined)
  return {
    read: async (includeMetadata = false): Promise<ConversationAgentInfoAnswer> => {
      try { return publicModelCatalog(await answer, includeMetadata) }
      catch (error) {
        const refusal = refusalOf(label, error)
        report(`[tend] ${label}'s model catalog is unavailable:`, refusal === error ? refusal.reason : error)
        throw refusal
      }
    },
    settled: rawSettled.promise,
    released: () => released,
    abort: close,
  }
}
