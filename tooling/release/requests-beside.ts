import type { Files } from "../../packages/world/src/index"
import { realWorld } from "../../packages/world/src/real"
import type { HomeRequest, HomeRequests } from "./requests"

export const USAGE = "bun tooling/release/requests-beside.ts <absolute source folder> <absolute build folder>"

export const BEFORE = `${import.meta.dir}/requests-before.ts`

export const RENDERED = "requests.json"

export const sourceRequests = (source: string): string => `${source}/tooling/release/requests.ts`

export const requestsOf = async (files: Pick<Files, "kind">, source: string): Promise<string> => ((await files.kind(sourceRequests(source))).kind === "file" ? sourceRequests(source) : BEFORE)

type Named<Args extends readonly unknown[]> = { readonly [At in keyof Args]: string }

type Params = { readonly [Name in keyof HomeRequests]: Named<Parameters<HomeRequests[Name]>> }

export const PARAMS: Params = {
  tendies: [],
  startHome: ["machine"],
  programs: ["tendy", "executable"],
  ladders: ["tendy"],
  links: [],
  write: ["tendy", "id", "value"],
  writeHere: ["id", "value"],
  yours: ["machine"],
  start: ["parent", "machine"],
  say: ["tendy", "words", "id"],
  transcript: ["tendy"],
  keep: ["key", "value"],
  kept: ["key"],
}

export const NAMES = Object.keys(PARAMS) as (keyof HomeRequests)[]

export type Rendered = { readonly params: readonly string[]; readonly procedure: string; readonly input: unknown }

export const slot = (param: string): string => `{{${param}}}`

export const rendered = (requests: HomeRequests): Readonly<Record<string, Rendered>> =>
  Object.fromEntries(NAMES.filter((name) => typeof requests[name] === "function").map((name) => {
    const params: readonly string[] = PARAMS[name]
    const request = (requests[name] as (...args: readonly string[]) => HomeRequest)(...params.map(slot))
    return [name, { params, procedure: request.procedure, input: request.input }]
  }))

const filled = (value: unknown, slots: ReadonlyMap<string, unknown>): unknown => {
  if (typeof value === "string") return slots.has(value) ? slots.get(value) : [...slots].reduce((text, [token, arg]) => (typeof arg === "string" ? text.replaceAll(token, arg) : text), value)
  if (Array.isArray(value)) return value.map((one) => filled(one, slots))
  if (typeof value === "object" && value !== null) return Object.fromEntries(Object.entries(value).map(([key, one]) => [key, filled(one, slots)]))
  return value
}

export type Read = { readonly kind: "read"; readonly requests: HomeRequests } | { readonly kind: "refused"; readonly why: string }

const isRendered = (raw: unknown): raw is Rendered =>
  typeof raw === "object" && raw !== null && Array.isArray((raw as Rendered).params) && typeof (raw as Rendered).procedure === "string" && "input" in raw

export const readRendered = (raw: unknown, where: string): Read => {
  const offered = (typeof raw === "object" && raw !== null ? raw : {}) as Readonly<Record<string, unknown>>
  const missing = NAMES.filter((name) => {
    const one = offered[name]
    return !isRendered(one) || JSON.stringify(one.params) !== JSON.stringify(PARAMS[name])
  })
  if (missing.length > 0) return { kind: "refused", why: `${where} offers no ${missing.join(", ")} in the words a gate asks` }
  const fill = (name: keyof HomeRequests) => (...args: readonly unknown[]): HomeRequest => {
    const one = offered[name] as Rendered
    return { procedure: one.procedure, input: filled(one.input, new Map(one.params.map((param, at) => [slot(param), args[at]]))) }
  }
  return { kind: "read", requests: Object.fromEntries(NAMES.map((name) => [name, fill(name)])) as unknown as HomeRequests }
}

export const requestsIn = async (files: Pick<Files, "kind" | "read">, build: string): Promise<Read> => {
  const path = `${build}/${RENDERED}`
  if ((await files.kind(path)).kind !== "file") return { kind: "refused", why: `${build} carries no ${RENDERED}, the requests its Home reads` }
  try {
    return readRendered(JSON.parse(new TextDecoder().decode(await files.read(path))), path)
  } catch (error) {
    return { kind: "refused", why: `${path} is no JSON: ${String(error)}` }
  }
}

if (import.meta.main) {
  const [source, build, ...rest] = process.argv.slice(2)
  if (source === undefined || build === undefined || rest.length > 0) {
    console.error(USAGE)
    process.exit(2)
  }
  const files = realWorld().files
  const { HOME_REQUESTS: requests } = (await import(await requestsOf(files, source))) as { readonly HOME_REQUESTS: HomeRequests }
  await files.writeAtomic(`${build}/${RENDERED}`, new TextEncoder().encode(`${JSON.stringify(rendered(requests), null, 2)}\n`))
}
