/** Brian's cache-only Pi model extension. The Workers station alone resolves
 * credentials and fetches LiteLLM metadata; this source reads only its
 * private, sanitized local cache. It runs harmlessly on alpha.48 too: that
 * launcher supplies no cache-path environment variable, so it does nothing. */
export const LITELLM_MODEL_DISCOVERY_SOURCE = String.raw`const MAX_BYTES = 512 * 1024
const MAX_MODELS = 512
const REFRESH_MS = 60 * 60 * 1000
const MAX_AGE_MS = 2 * REFRESH_MS
const CACHE_VERSION = 2
const BASE_ORIGIN = "https://litellm-proxy-veovcvckyq-uw.a.run.app"
const ROUTE = /^[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)+$/

const record = value => value !== null && typeof value === "object" && !Array.isArray(value) ? value : {}
const route = value => typeof value === "string" && value.length <= 200 && ROUTE.test(value)
const rate = value => typeof value === "number" && Number.isFinite(value) && value >= 0
const positive = value => typeof value === "number" && Number.isSafeInteger(value) && value > 0
const oneLine = value => typeof value === "string" && value.length > 0 && value.length <= 200 && !/[\x00-\x1f\x7f]/.test(value)
const suffix = id => id.slice(id.lastIndexOf("/") + 1)
const upstream = id => id.slice(0, id.indexOf("/"))
const prefixScore = (a, b) => {
  let score = 0
  while (score < a.length && score < b.length && a[score] === b[score]) score++
  return score + (a.slice(a.lastIndexOf("-")) === b.slice(b.lastIndexOf("-")) ? 100 : 0)
}
const templateFor = (id, baseline) => (baseline.some(model => upstream(model.id) === upstream(id))
  ? baseline.filter(model => upstream(model.id) === upstream(id)) : baseline)
  .sort((a, b) => prefixScore(suffix(id), suffix(b.id)) - prefixScore(suffix(id), suffix(a.id)))[0]

const trustedBaseline = existing => existing.length > 0 && existing.length <= MAX_MODELS && existing.every(model => {
  if (model.provider !== "litellm" || !route(model.id) || typeof model.baseUrl !== "string") return false
  try {
    const base = new URL(model.baseUrl)
    return base.origin === BASE_ORIGIN && (base.pathname === "/v1" || base.pathname === "/v1/") &&
      base.search === "" && base.hash === "" && base.username === "" && base.password === ""
  } catch { return false }
})

async function readPublicCache(path, at) {
  if (typeof path !== "string" || !path.startsWith("/") || path.includes("\0")) return null
  const fs = await import("node:fs/promises")
  const { constants } = await import("node:fs")
  const { basename, dirname, join, resolve } = await import("node:path")
  if (basename(path) !== "catalog.json") return null
  const requestedParent = resolve(dirname(path))
  const expected = process.getuid?.()
  const own = info => (expected === undefined || info.uid === expected) && (info.mode & 0o077) === 0
  const namedParent = await fs.lstat(requestedParent)
  if (!namedParent.isDirectory() || namedParent.isSymbolicLink() || !own(namedParent)) return null
  const parent = await fs.realpath(requestedParent)
  const directory = await fs.lstat(parent)
  if (!directory.isDirectory() || directory.isSymbolicLink() || !own(directory) || directory.dev !== namedParent.dev || directory.ino !== namedParent.ino) return null
  const file = join(parent, "catalog.json")
  const named = await fs.lstat(file)
  if (!named.isFile() || named.isSymbolicLink() || named.nlink !== 1 || named.size > MAX_BYTES || !own(named)) return null
  const handle = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW)
  let parsed
  try {
    const opened = await handle.stat()
    if (!opened.isFile() || opened.nlink !== 1 || !own(opened) || opened.dev !== named.dev || opened.ino !== named.ino || opened.size > MAX_BYTES) return null
    const bytes = await handle.readFile()
    const after = await handle.stat()
    if (bytes.byteLength > MAX_BYTES || after.dev !== opened.dev || after.ino !== opened.ino || after.size !== opened.size || after.mtimeMs !== opened.mtimeMs || after.ctimeMs !== opened.ctimeMs) return null
    const stillNamed = await fs.lstat(requestedParent)
    const stillCanonical = await fs.lstat(parent)
    if (!stillNamed.isDirectory() || stillNamed.isSymbolicLink() || !own(stillNamed) || stillNamed.dev !== namedParent.dev || stillNamed.ino !== namedParent.ino ||
        !stillCanonical.isDirectory() || stillCanonical.isSymbolicLink() || !own(stillCanonical) || stillCanonical.dev !== directory.dev || stillCanonical.ino !== directory.ino ||
        await fs.realpath(requestedParent) !== parent) return null
    parsed = JSON.parse(bytes.toString("utf8"))
  } finally { await handle.close() }
  const cache = record(parsed)
  if (Object.keys(cache).sort().join(",") !== "models,updatedAt,version" || cache.version !== CACHE_VERSION ||
      typeof cache.updatedAt !== "string" || !Array.isArray(cache.models) || cache.models.length === 0 || cache.models.length > MAX_MODELS) return null
  const observed = Date.parse(cache.updatedAt)
  if (!Number.isFinite(observed) || new Date(observed).toISOString() !== cache.updatedAt || observed > at + 5 * 60 * 1000 || at - observed > MAX_AGE_MS) return null
  const seen = new Set()
  const models = []
  for (const raw of cache.models) {
    const model = record(raw)
    const cost = record(model.cost)
    if (Object.keys(model).sort().join(",") !== "contextWindow,cost,id,input,maxTokens,name,reasoning" ||
        !route(model.id) || seen.has(model.id) || !oneLine(model.name) || typeof model.reasoning !== "boolean" ||
        !positive(model.contextWindow) || !positive(model.maxTokens) || !Array.isArray(model.input) ||
        !model.input.includes("text") || model.input.some(kind => kind !== "text" && kind !== "image") ||
        Object.keys(cost).sort().join(",") !== "cacheRead,cacheWrite,input,output" || Object.values(cost).some(value => !rate(value))) return null
    seen.add(model.id)
    models.push({ id: model.id, name: model.name, reasoning: model.reasoning, input: [...model.input],
      contextWindow: model.contextWindow, maxTokens: model.maxTokens,
      cost: { input: cost.input, output: cost.output, cacheRead: cost.cacheRead, cacheWrite: cost.cacheWrite } })
  }
  return models
}

const register = (pi, baseline, cached) => {
  const known = new Map(baseline.map(model => [model.id, model]))
  const models = []
  for (const publicModel of cached) {
    const template = known.get(publicModel.id) ?? templateFor(publicModel.id, baseline)
    if (!template) return false
    models.push({ ...template, ...publicModel, provider: "litellm", baseUrl: template.baseUrl,
      api: template.api, cost: { ...template.cost, ...publicModel.cost } })
  }
  pi.registerProvider("litellm", { models })
  return true
}

export function registerModelDiscovery(pi, { clock, environment }) {
  let timer
  let active = false
  let activation = 0
  let baseline
  let applied = false
  const refresh = async (ctx, generation) => {
    if (!active || generation !== activation) return
    const path = environment.TEND_LITELLM_CATALOG_CACHE
    if (!path) return // alpha.48: no new environment or daemon contract required.
    try {
      const existing = ctx.modelRegistry.getAvailable().filter(model => model.provider === "litellm")
      baseline ??= [...existing]
      if (!trustedBaseline(baseline)) return
      const cached = await readPublicCache(path, clock.now()).catch(() => null)
      if (!active || generation !== activation) return
      if (cached === null) {
        if (applied) { pi.registerProvider("litellm", { models: baseline }); applied = false }
        return
      }
      applied = register(pi, baseline, cached)
    } catch { /* Preserve Pi's baseline; never log a path or private setup. */ }
  }
  pi.on("session_start", async (_event, ctx) => {
    clock.clearTimeout(timer)
    active = true
    const generation = ++activation
    await refresh(ctx, generation)
    if (!active || generation !== activation || !environment.TEND_LITELLM_CATALOG_CACHE) return
    const tick = () => {
      if (!active || generation !== activation) return
      timer = clock.setTimeout(tick, REFRESH_MS)
      void refresh(ctx, generation)
    }
    timer = clock.setTimeout(tick, REFRESH_MS)
  })
  pi.on("session_shutdown", () => { active = false; activation++; clock.clearTimeout(timer) })
}

export default function (pi) {
  registerModelDiscovery(pi, {
    environment: process.env,
    clock: {
      now: Date.now,
      setTimeout: (callback, ms) => { const timer = setTimeout(callback, ms); timer.unref?.(); return timer },
      clearTimeout: timer => clearTimeout(timer),
    },
  })
}
`
