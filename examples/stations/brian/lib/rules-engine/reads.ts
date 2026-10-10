import type { CheckEvidence } from "./rules"

export type ReadValue =
  | { path: string; kind: "value"; value: string | number | boolean | null }
  | { path: string; kind: "list"; length: number }
  | { path: string; kind: "record"; size: number }
  | { path: string; kind: "absent" }

export type CheckWithReads = CheckEvidence & { reads: ReadValue[] }

const atPath = (root: unknown, keys: readonly string[]): unknown => {
  let value = root
  for (const key of keys) {
    if (value === null || typeof value !== "object" || !Object.hasOwn(value, key)) return undefined
    value = (value as Record<string, unknown>)[key]
  }
  return value
}

const readValue = (path: string, value: unknown): ReadValue => {
  if (value === undefined) return { path, kind: "absent" }
  if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") return { path, kind: "value", value }
  if (Array.isArray(value)) return { path, kind: "list", length: value.length }
  if (typeof value === "object" && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)) return { path, kind: "record", size: Object.keys(value).length }
  throw new Error(`Cannot summarize read: ${path}`)
}

export const withReads = (checks: readonly CheckEvidence[], reads: Readonly<Record<string, readonly string[]>>, subject: unknown, input: unknown): CheckWithReads[] =>
  checks.map((check) => {
    const paths = reads[check.name]
    if (!Object.hasOwn(reads, check.name) || paths === undefined) throw new Error(`Missing reads for check: ${check.name}`)
    return {
      ...check,
      reads: paths.filter((path) => path !== "").map((path) => {
        const keys = path.split(".")
        const value = keys[0] === "input" ? atPath(input, keys.slice(1)) : atPath(subject, keys)
        return readValue(path, value)
      }),
    }
  })
