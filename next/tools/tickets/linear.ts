import { decodedOr, decodeWith, nullable, refusal, sleep, text, TOOL_DEADLINE_MS, whole, type Decoder, type Got, type Json, type Refusing, type Tend } from "tend"

export const LINEAR = "https://api.linear.app/graphql"

export const TOKEN = "tickets.linear.token"

export const NOT_BEFORE = "linear.notBefore"

export const UNSAID_WAIT_MS = 60_000

const RESET_HEADERS = ["x-ratelimit-requests-reset", "x-ratelimit-complexity-reset"]

type Fields = { readonly [field: string]: unknown }

type GraphqlError = { readonly message: string; readonly code: string | null; readonly at: string | null }

export type Whole = { readonly data: Fields; readonly errors: readonly GraphqlError[] }

export const no = (kind: Refusing, why: string): Got<never> => ({ kind: "refused", refusal: refusal(kind, why) })

const isFields = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value)

export const fieldsAt = (value: unknown, ...path: readonly string[]): Fields | null => {
  const found = path.reduce<unknown>((at, field) => (isFields(at) ? at[field] : null), value)
  return isFields(found) ? found : null
}

const errorOf = (raw: unknown): GraphqlError => {
  const fields = isFields(raw) ? raw : {}
  const extensions = isFields(fields.extensions) ? fields.extensions : {}
  const path = Array.isArray(fields.path) ? fields.path : []
  return {
    message: typeof fields.message === "string" ? fields.message : "an error Linear gave no words for",
    code: typeof extensions.code === "string" ? extensions.code : null,
    at: typeof path[0] === "string" ? path[0] : null,
  }
}

const headerOf = (headers: readonly (readonly [string, string])[], name: string): string | null =>
  headers.find(([key]) => key.toLowerCase() === name)?.[1] ?? null

export const stamp = (ms: number): string => new Date(ms).toISOString()

const allowedAgainAt = (headers: readonly (readonly [string, string])[], now: number): number => {
  const resets = RESET_HEADERS.map((name) => Number(headerOf(headers, name))).filter((at) => Number.isFinite(at) && at > now)
  if (resets.length > 0) return Math.max(...resets)
  const seconds = Number(headerOf(headers, "retry-after"))
  return Number.isFinite(seconds) && seconds > 0 ? now + seconds * 1000 : now + UNSAID_WAIT_MS
}

const waitedOut = async (tend: Tend): Promise<Got<never> | null> => {
  const until = decodedOr(nullable(whole), await tend.store.get(NOT_BEFORE), null)
  const now = tend.world.clock.now()
  if (until === null || until <= now) return null
  if (until - now >= TOOL_DEADLINE_MS) return no("unreachable", `Linear limits the rate until ${stamp(until)}; call again then`)
  await sleep(tend.world.clock, until - now, tend.signal)
  return null
}

const tokenOf = (tend: Tend): string | null => {
  const read = tend.setting(TOKEN, nullable(text))
  if (read.kind === "refused" || read.value === null || read.value.trim() === "") return null
  return read.value.trim()
}

const reasonOf = (errors: readonly GraphqlError[], status: number): string =>
  errors.length === 0 ? `Linear answered HTTP ${status}` : errors.map((error) => error.message).join("; ")

const parsed = (body: Uint8Array): unknown => {
  try {
    return JSON.parse(new TextDecoder().decode(body))
  } catch {
    return null
  }
}

export const answered = async (tend: Tend, query: string, variables: Json): Promise<Got<Whole>> => {
  const token = tokenOf(tend)
  if (token === null) return no("invalid", `Linear needs an API key: set the secret ${TOKEN}`)
  const waiting = await waitedOut(tend)
  if (waiting !== null) return waiting
  const sent = await tend.world.http.send(
    {
      method: "POST",
      url: LINEAR,
      socket: null,
      headers: [
        ["authorization", token],
        ["content-type", "application/json"],
      ],
      body: new TextEncoder().encode(JSON.stringify({ query, variables })),
    },
    tend.signal,
  )
  if (sent.kind !== "response") return no("unreachable", `Linear could not be reached: ${sent.why}`)
  const body = parsed(sent.body)
  const errors = isFields(body) && Array.isArray(body.errors) ? body.errors.map(errorOf) : []
  const reason = reasonOf(errors, sent.status)
  if (sent.status === 401 || errors.some((error) => error.code === "AUTHENTICATION_ERROR")) {
    return no("denied", `Linear refused the API key in ${TOKEN}: ${reason}. Set ${TOKEN} to a working key`)
  }
  if (sent.status === 429 || errors.some((error) => error.code === "RATELIMITED")) {
    const until = allowedAgainAt(sent.headers, tend.world.clock.now())
    await tend.store.put(NOT_BEFORE, until)
    return no("unreachable", `Linear limits the rate: ${reason}. The next call waits until ${stamp(until)}`)
  }
  if (sent.status < 200 || sent.status >= 300) return no("unreachable", `Linear answered HTTP ${sent.status}: ${reason}`)
  if (!isFields(body)) return no("unreachable", "Linear's answer could not be read as JSON")
  return { kind: "value", value: { data: isFields(body.data) ? body.data : {}, errors } }
}

export const graphql = async (tend: Tend, query: string, variables: Json): Promise<Got<Fields>> => {
  const whole = await answered(tend, query, variables)
  if (whole.kind !== "value") return whole
  if (whole.value.errors.length > 0) return no("invalid", `Linear refused the request: ${reasonOf(whole.value.errors, 200)}`)
  return { kind: "value", value: whole.value.data }
}

export const nodesAt = (value: unknown, ...path: readonly string[]): readonly unknown[] => {
  const nodes = fieldsAt(value, ...path)?.nodes
  return Array.isArray(nodes) ? nodes : []
}

export type Each<T> = { readonly kept: readonly T[]; readonly warnings: readonly string[] }

export const eachOf = <T>(nodes: readonly unknown[], decoder: Decoder<T>, what: string): Each<T> =>
  nodes.reduce<Each<T>>(
    (seen, node, at) => {
      const read = decodeWith(decoder, node)
      if (read.kind === "decoded") return { kept: [...seen.kept, read.value], warnings: seen.warnings }
      const named = isFields(node) && typeof node.identifier === "string" ? node.identifier : `${what} ${at + 1}`
      return { kept: seen.kept, warnings: [...seen.warnings, `Linear's ${named} could not be read and was left out: ${read.why}`] }
    },
    { kept: [], warnings: [] },
  )
