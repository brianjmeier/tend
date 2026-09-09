/** Internal transport metadata; never an authored SDK argument or authority. */
export type DiagnosticContextV1 = { readonly schemaVersion: 1; readonly traceparent: string }
export type DiagnosticDropReason = "invalid" | "unsupported-version" | "oversized"
export type DiagnosticOutcome =
  | { readonly kind: "absent" }
  | { readonly kind: "valid"; readonly context: DiagnosticContextV1 }
  | { readonly kind: "dropped"; readonly reason: DiagnosticDropReason }
export const DIAGNOSTIC_CONTEXT_BYTE_LIMIT = 256
export const DIAGNOSTIC_VERSION_HEADER = "tend-diagnostic-version"
export const DIAGNOSTIC_PARENT_HEADER = "traceparent"

const absent: DiagnosticOutcome = { kind: "absent" }
const dropped = (reason: DiagnosticDropReason): DiagnosticOutcome => ({ kind: "dropped", reason })
const parentPattern = /^00-([0-9a-f]{32})-([0-9a-f]{16})-(00|01)$/
const contextFor = (traceparent: unknown): DiagnosticOutcome => {
  if (typeof traceparent !== "string" || traceparent.length !== 55) return dropped("invalid")
  const match = parentPattern.exec(traceparent)
  return match && !/^0+$/.test(match[1]!) && !/^0+$/.test(match[2]!)
    ? { kind: "valid", context: { schemaVersion: 1, traceparent } }
    : dropped("invalid")
}

// Stop as soon as rejection is known; never encode an oversized incoming string.
const stringBytes = (value: string, json: boolean): number => {
  let bytes = json ? 2 : 0
  for (const character of value) {
    const point = character.codePointAt(0)!
    bytes += json && (point === 34 || point === 92 || [8, 9, 10, 12, 13].includes(point)) ? 2
      : json && (point < 32 || (point >= 0xd800 && point <= 0xdfff)) ? 6
      : point < 0x80 ? 1 : point < 0x800 ? 2 : point < 0x10000 ? 3 : 4
    if (bytes > DIAGNOSTIC_CONTEXT_BYTE_LIMIT) return DIAGNOSTIC_CONTEXT_BYTE_LIMIT + 1
  }
  return bytes
}
const isScalar = (value: unknown): value is string | number | boolean | null =>
  value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean"
const scalarBytes = (value: string | number | boolean | null): number =>
  typeof value === "string" ? stringBytes(value, true) : JSON.stringify(value).length

export const decodeNativeDiagnosticContext = (value: unknown): DiagnosticOutcome => {
  if (value === undefined) return absent
  if (value === null || typeof value !== "object" || Array.isArray(value)) return dropped("invalid")
  let keys = 0
  for (const key in value) {
    if (!Object.hasOwn(value, key)) continue
    if (key !== "schemaVersion" && key !== "traceparent") return dropped("invalid")
    keys++
  }
  if (keys !== 2) return dropped("invalid")
  const { schemaVersion, traceparent } = value as Record<string, unknown>
  if (!isScalar(schemaVersion) || !isScalar(traceparent)) return dropped("invalid")
  if (33 + scalarBytes(schemaVersion) + scalarBytes(traceparent) > DIAGNOSTIC_CONTEXT_BYTE_LIMIT) return dropped("oversized")
  if (schemaVersion !== 1) return dropped(
    typeof schemaVersion === "number" && Number.isSafeInteger(schemaVersion) && schemaVersion >= 0
      ? "unsupported-version" : "invalid",
  )
  return contextFor(traceparent)
}

/** Decides the carrier from the header list as it was handed over — every
 *  `[name, value]` pair, a `Headers` object included. A name that appears
 *  twice is Tend's own refusal, decided here rather than left to how a
 *  runtime joins or collapses repeats before `get` (Bun 1.3.5 comma-joined a
 *  repeated request header; 1.3.11 keeps its last value and hands over one
 *  pair, leaving nothing here to refuse). Values are exact: a joined
 *  `1, 1` is not a version, and surrounding whitespace is not stripped. */
export const decodeDiagnosticHeaders = (headers: Iterable<readonly [string, string]>): DiagnosticOutcome => {
  let version: string | null = null
  let parent: string | null = null
  for (const [name, value] of headers) {
    const lowered = name.toLowerCase()
    if (lowered === DIAGNOSTIC_VERSION_HEADER) {
      if (version !== null) return dropped("invalid")
      version = value
    } else if (lowered === DIAGNOSTIC_PARENT_HEADER) {
      if (parent !== null) return dropped("invalid")
      parent = value
    }
  }
  if (version === null && parent === null) return absent
  if (version === null || parent === null) return dropped("invalid")
  if (stringBytes(version, false) + stringBytes(parent, false) > DIAGNOSTIC_CONTEXT_BYTE_LIMIT) return dropped("oversized")
  if (version !== "1") return dropped(
    /^(0|[1-9][0-9]*)$/.test(version) && Number.isSafeInteger(Number(version))
      ? "unsupported-version" : "invalid",
  )
  return contextFor(parent)
}

export const encodeDiagnosticHeaders = (value: unknown): Record<string, string> => {
  const result = decodeNativeDiagnosticContext(value)
  return result.kind === "valid"
    ? { [DIAGNOSTIC_VERSION_HEADER]: "1", [DIAGNOSTIC_PARENT_HEADER]: result.context.traceparent }
    : {}
}
