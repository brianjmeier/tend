export type SavedCodeKind = "program" | "render" | "check"

export const SAVED_CODE_KINDS: readonly SavedCodeKind[] = ["program", "render", "check"]

export const SAVED_CODE_NAME_MAX = 40
export const SAVED_CODE_NAME_PATTERN = "^[a-z0-9][a-z0-9-]*$"
export const SAVED_CODE_SOURCE_MAX_BYTES = 64 * 1024
export const SAVED_CODE_ARGS_MAX_BYTES = 16 * 1024
export const SAVED_CODE_MAX_BYTES_PER_SESSION = 1024 * 1024
export const SAVED_CODE_MAX_PER_SESSION = 64

export type SavedCodeArgs = Readonly<Record<string, unknown>>

export type SavedCodeSaveInput = {
  readonly name: string
  readonly kind: SavedCodeKind
  readonly source: string
  readonly args?: SavedCodeArgs
}

export type SavedCodeNameInput = { readonly name: string }

export type SavedCodeSaver = { readonly session: string; readonly callsign: string }

export const SAVED_CODE_RUNS_KEPT = 20
export const SAVED_CODE_RUN_ERROR_MAX = 200

export type SavedCodeRun =
  | { readonly at: string; readonly ms: number; readonly ok: true }
  | { readonly at: string; readonly ms: number; readonly ok: false; readonly error: string }

export type SavedCodeRuns = { readonly count: number; readonly recent: readonly SavedCodeRun[] }

export type SavedCodeEntry = {
  readonly name: string
  readonly kind: SavedCodeKind
  readonly sha256: string
  readonly revision: number
  readonly savedBy: SavedCodeSaver
  readonly savedAt: string
  readonly runs?: SavedCodeRuns
}

export type SavedCode = SavedCodeEntry & {
  readonly source: string
  readonly args?: SavedCodeArgs
}

export type SavedCodeListing = { readonly code: readonly SavedCodeEntry[] }

export type SavedCodeRunInput = {
  readonly name: string
  readonly args?: SavedCodeArgs
}

/** What every call a saved program makes through `tools` resolves: the
 *  answer as JSON and its text, or a refusal's words with `isError`. */
export type SavedCodeToolAnswer = {
  readonly result: unknown
  readonly isError: boolean
  readonly text: string
}

export type SavedCodeRunCall = { readonly tool: string; readonly isError: boolean }

/** A program's answer, the Tend calls it made in order, and how long it ran. */
export type SavedCodeRunAnswer = {
  readonly result: unknown
  readonly log: readonly SavedCodeRunCall[]
  readonly ms: number
}

export const CODE_RUN_TIMEOUT_MS = 60_000
export const CODE_RUN_ANSWER_MAX_BYTES = 64 * 1024

export type SavedCodeHeldInput = { readonly session: string }

export type SavedCodeHeld = { readonly code: readonly SavedCode[] }

export type SavedCodeShelf = Readonly<Record<string, SavedCode>>

const encoder = new TextEncoder()

export const utf8Bytes = (text: string): number => encoder.encode(text).byteLength

export const savedCodeBytes = (record: Pick<SavedCode, "source" | "args">): number =>
  utf8Bytes(record.source) + (record.args === undefined ? 0 : utf8Bytes(JSON.stringify(record.args)))

export const checkSavedCodeLimits = (
  record: Pick<SavedCode, "name" | "source" | "args">,
  refuse: (detail: string) => never,
): void => {
  const { name, source, args } = record
  if (name.length > SAVED_CODE_NAME_MAX || !new RegExp(SAVED_CODE_NAME_PATTERN).test(name)) {
    refuse(`A saved code's name is lowercase letters, digits and dashes, at most ${SAVED_CODE_NAME_MAX} characters; "${name}" is not.`)
  }
  const sourceBytes = utf8Bytes(source)
  if (sourceBytes > SAVED_CODE_SOURCE_MAX_BYTES) refuse(`A saved source is at most ${SAVED_CODE_SOURCE_MAX_BYTES} bytes; "${name}" is ${sourceBytes}.`)
  const argsBytes = args === undefined ? 0 : utf8Bytes(JSON.stringify(args))
  if (argsBytes > SAVED_CODE_ARGS_MAX_BYTES) refuse(`A saved code's args are at most ${SAVED_CODE_ARGS_MAX_BYTES} bytes of JSON; "${name}" has ${argsBytes}.`)
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const ENTRY_KEYS = ["name", "kind", "source", "args", "sha256", "revision", "savedBy", "savedAt", "runs"]

const isCount = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0

const decodeRun = (value: unknown, at: string, refuse: (detail: string) => never): SavedCodeRun => {
  if (!isObject(value)) refuse(`${at} must be an object`)
  const { ok, error, ms } = value
  if (typeof value.at !== "string" || Number.isNaN(Date.parse(value.at))) refuse(`${at}.at is invalid`)
  if (!isCount(ms)) refuse(`${at}.ms is invalid`)
  if (ok === true && Object.keys(value).length === 3) return { at: value.at, ms, ok }
  if (ok === false && typeof error === "string" && error.length <= SAVED_CODE_RUN_ERROR_MAX && Object.keys(value).length === 4) return { at: value.at, ms, ok, error }
  return refuse(`${at} is neither an ok run nor a failed one with its error`)
}

const decodeRuns = (value: unknown, at: string, refuse: (detail: string) => never): SavedCodeRuns => {
  if (!isObject(value) || Object.keys(value).length !== 2) refuse(`${at} must be {count, recent}`)
  const { count, recent } = value
  if (!Array.isArray(recent) || recent.length > SAVED_CODE_RUNS_KEPT) refuse(`${at}.recent holds at most ${SAVED_CODE_RUNS_KEPT} runs`)
  if (!isCount(count) || count < recent.length) refuse(`${at}.count is invalid`)
  return { count, recent: recent.map((run, index) => decodeRun(run, `${at}.recent.${index}`, refuse)) }
}

export const decodeSavedCodeShelf = (value: unknown, where: string, refuse: (detail: string) => never): SavedCodeShelf => {
  if (!isObject(value)) refuse(`${where} must be an object`)
  const names = Object.keys(value)
  if (names.length > SAVED_CODE_MAX_PER_SESSION) refuse(`${where} holds more than ${SAVED_CODE_MAX_PER_SESSION} entries`)
  const shelf: Record<string, SavedCode> = {}
  let bytes = 0
  for (const name of names) {
    const at = `${where}.${name}`
    const entry = value[name]
    if (!isObject(entry)) refuse(`${at} must be an object`)
    for (const key of Object.keys(entry)) if (!ENTRY_KEYS.includes(key)) refuse(`${at} does not take "${key}"`)
    const { kind, source, args, sha256, revision, savedBy, savedAt, runs } = entry
    if (entry.name !== name) refuse(`${at}.name must match its key`)
    if (!SAVED_CODE_KINDS.includes(kind as SavedCodeKind)) refuse(`${at}.kind is invalid`)
    if (typeof source !== "string" || source.length === 0) refuse(`${at}.source is invalid`)
    if (args !== undefined && !isObject(args)) refuse(`${at}.args must be an object`)
    checkSavedCodeLimits({ name, source, ...(args === undefined ? {} : { args }) }, (detail) => refuse(`${at}: ${detail}`))
    if (typeof sha256 !== "string" || !/^[a-f0-9]{64}$/.test(sha256)) refuse(`${at}.sha256 is invalid`)
    if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 1) refuse(`${at}.revision is invalid`)
    if (!isObject(savedBy) || typeof savedBy.session !== "string" || typeof savedBy.callsign !== "string") refuse(`${at}.savedBy is invalid`)
    if (typeof savedAt !== "string" || Number.isNaN(Date.parse(savedAt))) refuse(`${at}.savedAt is invalid`)
    const record: SavedCode = {
      name,
      kind: kind as SavedCodeKind,
      source,
      ...(args === undefined ? {} : { args: structuredClone(args) }),
      sha256,
      revision,
      savedBy: { session: savedBy.session, callsign: savedBy.callsign },
      savedAt,
      ...(runs === undefined ? {} : { runs: decodeRuns(runs, `${at}.runs`, refuse) }),
    }
    bytes += savedCodeBytes(record)
    shelf[name] = record
  }
  if (bytes > SAVED_CODE_MAX_BYTES_PER_SESSION) refuse(`${where} holds more than ${SAVED_CODE_MAX_BYTES_PER_SESSION} bytes`)
  return shelf
}
