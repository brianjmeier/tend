/** Brian's Pi-side catalog discovery, supplied as an authored program file.
 * Pi runs this in its own process; Tend neither reads credentials nor names a
 * provider in its generic model transport. */
export const LITELLM_MODEL_DISCOVERY_SOURCE = String.raw`const MAX_BYTES = 512 * 1024
const MAX_MODELS = 512
const REFRESH_MS = 5 * 60 * 1000
const ID = /^[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)+$/

const record = value => value !== null && typeof value === "object" && !Array.isArray(value) ? value : {}
const positive = value => typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined
const rate = value => typeof value === "number" && Number.isFinite(value) && value >= 0 ? Number((value * 1000000).toFixed(6)) : undefined

async function readCatalog(url, key, signal) {
  const response = await fetch(url, { headers: { Authorization: "Bearer " + key }, redirect: "error", signal })
  if (!response.ok || Number(response.headers.get("content-length")) > MAX_BYTES) throw new Error("Model catalog unavailable")
  const reader = response.body?.getReader()
  if (!reader) throw new Error("Model catalog unavailable")
  const chunks = []
  let size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > MAX_BYTES) throw new Error("Model catalog too large")
      chunks.push(value)
    }
  } finally { reader.releaseLock() }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength }
  return JSON.parse(new TextDecoder().decode(bytes))
}

const route = value => typeof value === "string" && value.length <= 200 && ID.test(value)
const suffix = id => id.slice(id.lastIndexOf("/") + 1)
const upstream = id => id.slice(0, id.indexOf("/"))
const prefixScore = (a, b) => {
  let score = 0
  while (score < a.length && score < b.length && a[score] === b[score]) score++
  return score + (a.slice(a.lastIndexOf("-")) === b.slice(b.lastIndexOf("-")) ? 100 : 0)
}
const templateFor = (id, existing) => (existing.some(model => upstream(model.id) === upstream(id))
  ? existing.filter(model => upstream(model.id) === upstream(id)) : existing)
  .sort((a, b) => prefixScore(suffix(id), suffix(b.id)) - prefixScore(suffix(id), suffix(a.id)))[0]

function discoveredModels(existing, baseline, inventory, details) {
  const ids = record(inventory).data
  const rows = record(details).data
  if (!Array.isArray(ids) || !Array.isArray(rows) || ids.length === 0 || ids.length > MAX_MODELS || rows.length > MAX_MODELS) throw new Error("Invalid model catalog")
  const available = new Set()
  for (const row of ids) {
    const entry = record(row)
    const id = entry.id
    if (!route(id) || available.has(id)) throw new Error("Invalid model route")
    if (entry.mode !== undefined && entry.mode !== "chat") continue
    available.add(id)
  }
  if (available.size === 0) throw new Error("No chat models")
  const info = new Map()
  for (const row of rows) {
    const item = record(row)
    if (route(item.model_name)) info.set(item.model_name, record(item.model_info))
  }
  if ([...available].some(id => !info.has(id))) throw new Error("Incomplete model metadata")
  const known = new Map([...baseline, ...existing].map(model => [model.id, model]))
  const models = []
  for (const id of available) {
    const configured = known.get(id)
    const own = info.get(id)
    if (configured) {
      const cost = {
        input: rate(own.input_cost_per_token) ?? configured.cost.input,
        output: rate(own.output_cost_per_token) ?? configured.cost.output,
        cacheRead: rate(own.cache_read_input_token_cost) ?? configured.cost.cacheRead,
        cacheWrite: rate(own.cache_creation_input_token_cost) ?? configured.cost.cacheWrite,
      }
      models.push({ ...configured, cost })
      continue
    }
    const template = templateFor(id, baseline)
    if (!template) continue
    if (own.mode !== undefined && own.mode !== "chat") continue
    const counterpart = [...info].find(([other]) => other !== id && suffix(other) === suffix(id))?.[1] ?? {}
    const input = rate(own.input_cost_per_token)
    const output = rate(own.output_cost_per_token)
    if (input === undefined || output === undefined) continue
    const donor = { ...counterpart, ...Object.fromEntries(Object.entries(own).filter(([, value]) => value !== null && value !== undefined)) }
    models.push({
      ...template,
      id,
      name: id,
      reasoning: typeof donor.supports_reasoning === "boolean" ? donor.supports_reasoning : template.reasoning,
      input: typeof donor.supports_vision === "boolean" ? donor.supports_vision ? ["text", "image"] : ["text"] : template.input,
      contextWindow: positive(donor.max_input_tokens) ?? positive(donor.max_tokens) ?? template.contextWindow,
      maxTokens: positive(donor.max_output_tokens) ?? positive(donor.max_tokens) ?? template.maxTokens,
      cost: {
        input,
        output,
        cacheRead: rate(own.cache_read_input_token_cost) ?? template.cost.cacheRead,
        cacheWrite: rate(own.cache_creation_input_token_cost) ?? template.cost.cacheWrite,
      },
    })
  }
  models.sort((a, b) => a.id.localeCompare(b.id))
  const sortedExisting = [...existing].sort((a, b) => a.id.localeCompare(b.id))
  return models.length === sortedExisting.length && models.every((model, index) => {
    const previous = sortedExisting[index]
    return model.id === previous.id && model.cost.input === previous.cost.input && model.cost.output === previous.cost.output &&
      model.cost.cacheRead === previous.cost.cacheRead && model.cost.cacheWrite === previous.cost.cacheWrite
  }) ? null : models
}

export default function (pi) {
  let timer
  let active = false
  let refreshingGeneration
  let baseline
  let activation = 0
  let requestController
  const refresh = async (ctx, generation) => {
    if (!active || generation !== activation || refreshingGeneration === generation) return
    if (["1", "true", "yes"].includes(String(process.env.PI_OFFLINE).toLowerCase())) return
    refreshingGeneration = generation
    try {
      const registry = ctx.modelRegistry
      const existing = registry.getAvailable().filter(model => model.provider === "litellm")
      if (existing.length === 0 || existing.length > MAX_MODELS) return
      baseline ??= [...existing]
      const key = await registry.getApiKeyForProvider("litellm")
      if (!key || !active || generation !== activation) return
      const base = new URL(existing[0].baseUrl)
      if (base.protocol !== "https:" && !(base.protocol === "http:" && ["127.0.0.1", "localhost"].includes(base.hostname))) return
      const signal = AbortSignal.any([requestController.signal, AbortSignal.timeout(10000)])
      const [inventory, details] = await Promise.all([
        readCatalog(new URL(base.pathname.replace(/\/$/, "") + "/models", base), key, signal),
        readCatalog(new URL(base.pathname.replace(/\/$/, "") + "/model/info", base), key, signal),
      ])
      if (!active || generation !== activation) return
      const models = discoveredModels(existing, baseline, inventory, details)
      if (models) pi.registerProvider("litellm", { models })
    } catch { /* Keep Pi's existing models; neither URLs nor credentials enter diagnostics. */ }
    finally { if (refreshingGeneration === generation) refreshingGeneration = undefined }
  }
  pi.on("session_start", async (_event, ctx) => {
    clearInterval(timer)
    requestController?.abort()
    active = true
    const generation = ++activation
    requestController = new AbortController()
    await refresh(ctx, generation)
    if (!active || generation !== activation) return
    timer = setInterval(() => { void refresh(ctx, generation) }, REFRESH_MS)
    timer.unref?.()
  })
  pi.on("session_shutdown", () => { active = false; activation++; requestController?.abort(); clearInterval(timer) })
}
`
