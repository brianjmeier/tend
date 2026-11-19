import type { Cut, Json } from "../../../../packages/protocol/src/index"

export const KEPT_BYTES = 8 * 1024
export const KEPT_HEAD_BYTES = 4 * 1024

export const WHOLE_BYTES = 16 * 1024 * 1024

const MIB = 1024 * 1024

const TRIM_STRING = 512
const TRIM_DEPTH = 4
const TRIM_ITEMS = 32
const TRIM_KEYS = 64

const encoder = new TextEncoder()
const decoder = new TextDecoder("utf-8")

const linesIn = (text: string): number => (text === "" ? 0 : text.split("\n").length)

export type Kept = { readonly text: string; readonly cut: Cut; readonly whole: string | null }

const lostWords = (bytes: number): string => `it was ${Math.floor(bytes / MIB)} MiB and more, past the ${WHOLE_BYTES / MIB} MiB Tend keeps of one text, so the rest was not kept`

export const kept = (text: string): Kept => {
  const bytes = encoder.encode(text)
  if (bytes.length <= KEPT_BYTES) return { text, cut: { kind: "whole" }, whole: null }
  const keeps = bytes.length <= WHOLE_BYTES
  const head = decoder.decode(bytes.subarray(0, KEPT_HEAD_BYTES)).replace(/�+$/u, "")
  const lastLine = head.lastIndexOf("\n")
  const made = lastLine > head.length * 0.6 ? head.slice(0, lastLine) : head
  return {
    text: made,
    cut: {
      kind: "cut",
      bytes: bytes.length - encoder.encode(made).length,
      lines: Math.max(0, linesIn(text) - linesIn(made)),
      rest: keeps ? { kind: "kept", bytes: bytes.length } : { kind: "lost", why: lostWords(bytes.length) },
    },
    whole: keeps ? text : null,
  }
}

const trimmedAt = (value: Json, depth: number): Json => {
  if (typeof value === "string") return value.length > TRIM_STRING ? `${value.slice(0, TRIM_STRING)}…` : value
  if (value === null || typeof value !== "object") return value
  if (depth >= TRIM_DEPTH) return "…"
  if (Array.isArray(value)) return value.slice(0, TRIM_ITEMS).map((entry) => trimmedAt(entry, depth + 1))
  return Object.fromEntries(Object.entries(value).slice(0, TRIM_KEYS).map(([key, held]) => [key, trimmedAt(held, depth + 1)]))
}

export const trimmed = (value: Json): Json => trimmedAt(value, 0)
