/** A resting program's authored model catalog crosses this boundary as
 * public facts only. Never serialize an authored callback's extra fields,
 * error, endpoint or credentials onto the wire. */

import type { AgentModelCatalog, ConversationAgentInfoAnswer } from "../../../../packages/tend/src/index"
import { withDeadline } from "../runtime/deadline"

const MAX_MODELS = 512
const MAX_NAME = 200
const READ_MS = 3_000

const clean = (value: unknown, limit: number): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= limit && !/[\x00-\x1f\x7f]/.test(value)

const rate = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0

export const publicModelCatalog = (catalog: AgentModelCatalog, includeMetadata = false): ConversationAgentInfoAnswer => {
  const rows = catalog?.rows
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > MAX_MODELS) throw new Error("The model catalog is unavailable; retry shortly.")
  if (typeof catalog.updatedAt !== "string" || !Number.isFinite(Date.parse(catalog.updatedAt)) || new Date(catalog.updatedAt).toISOString() !== catalog.updatedAt || typeof catalog.stale !== "boolean" || typeof catalog.selectable !== "boolean") {
    throw new Error("The model catalog is unavailable; retry shortly.")
  }
  const seen = new Set<string>()
  const models = rows.map((row) => {
    if (row === null || typeof row !== "object" || !clean(row.provider, 64) || !clean(row.id, MAX_NAME) || !clean(row.name, MAX_NAME)) {
      throw new Error("The model catalog is unavailable; retry shortly.")
    }
    const key = `${row.provider}/${row.id}`
    if (seen.has(key)) throw new Error("The model catalog is unavailable; retry shortly.")
    seen.add(key)
    const cost = row.cost
    if (cost === undefined || !rate(cost.input) || !rate(cost.output)) throw new Error("The model catalog is unavailable; retry shortly.")
    return {
      provider: row.provider, id: row.id, name: row.name,
      cost: { input: cost.input, output: cost.output },
      ...(includeMetadata && typeof row.reasoning === "boolean" ? { reasoning: row.reasoning } : {}),
      ...(includeMetadata && Number.isSafeInteger(row.contextWindow) && row.contextWindow! > 0 && row.contextWindow! <= 1_000_000_000 ? { contextWindow: row.contextWindow } : {}),
      ...(includeMetadata && Number.isSafeInteger(row.maxTokens) && row.maxTokens! > 0 && row.maxTokens! <= 1_000_000_000 ? { maxTokens: row.maxTokens } : {}),
      ...(includeMetadata && Array.isArray(row.input) && row.input.length > 0 && row.input.length <= 2 && row.input.includes("text") && row.input.every((kind: unknown) => kind === "text" || kind === "image")
        ? { input: [...new Set(row.input)] } : {}),
    }
  })
  return { commands: { commands: [] }, models: { models, catalog: { updatedAt: catalog.updatedAt, stale: catalog.stale, selectable: catalog.selectable } }, thinkingLevels: { levels: [] }, stats: null }
}

export const readRestingModelCatalog = async (
  read: (input: { readonly signal: AbortSignal }) => Promise<AgentModelCatalog>,
  includeMetadata = false,
): Promise<ConversationAgentInfoAnswer> => {
  const controller = new AbortController()
  try {
    const catalog = await withDeadline(Promise.resolve().then(() => read({ signal: controller.signal })), {
      ms: READ_MS,
      expired: () => { controller.abort(); throw new Error("The model catalog is unavailable; retry shortly.") },
    })
    return publicModelCatalog(catalog, includeMetadata)
  } catch {
    throw new Error("The model catalog is unavailable; retry shortly.")
  }
}
