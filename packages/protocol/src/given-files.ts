import { isRecord } from "./wire-vocabulary"

export const GIVE_MAX_BYTES = 1024 * 1024 * 1024
export const GIVE_CHUNK_BYTES = 1024 * 1024
export const GIVE_LABEL_MAX = 200
export const GIVEN_WAIT_MAX_MS = 30_000

export const GIVEN_LIST_PROCEDURE = "files.given"
export const GIVEN_READ_PROCEDURE = "files.read"
export const DOWNLOADS_LIST_PROCEDURE = "downloads.list"
export const DOWNLOADS_RETRY_PROCEDURE = "downloads.retry"
export const DOWNLOADS_AGAIN_PROCEDURE = "downloads.again"

export type GiveReceipt = {
  readonly id: string
  readonly name: string
  readonly bytes: number
}

export type GivenFile = GiveReceipt & {
  readonly session: string
  readonly callsign: string
  readonly label: string | null
  readonly at: number
}

export type GivenListing = {
  readonly revision: number
  readonly files: readonly GivenFile[]
}

export type DownloadState = "downloading" | "done" | "failed"

export type DownloadRecord = {
  readonly id: string
  readonly give: string
  readonly machine: string
  readonly session: string
  readonly callsign: string
  readonly name: string
  readonly label: string | null
  readonly bytes: number
  readonly doneBytes: number
  readonly state: DownloadState
  readonly cause: string | null
  readonly path: string | null
  readonly at: number
}

export type DownloadListing = {
  readonly downloads: readonly DownloadRecord[]
}

const refused = (what: string): never => { throw new Error(`The ${what} was refused.`) }

const decoderFor = (what: string) => {
  const fail = (): never => refused(what)
  const record = (value: unknown): Record<string, unknown> => isRecord(value) ? value : fail()
  const exactly = (value: unknown, keys: readonly string[]): Record<string, unknown> => {
    const body = record(value)
    return Object.keys(body).length === keys.length && keys.every((key) => Object.hasOwn(body, key)) ? body : fail()
  }
  return {
    fail,
    exactly,
    text: (value: unknown): string => typeof value === "string" ? value : fail(),
    textOrNull: (value: unknown): string | null => value === null ? null : typeof value === "string" ? value : fail(),
    count: (value: unknown): number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : fail(),
    list: (value: unknown): readonly unknown[] => Array.isArray(value) ? value : fail(),
  }
}

export const decodeGiveReceipt = (value: unknown): GiveReceipt => {
  const d = decoderFor("files.give answer")
  const body = d.exactly(value, ["id", "name", "bytes"])
  return { id: d.text(body.id), name: d.text(body.name), bytes: d.count(body.bytes) }
}

const decodeGivenFile = (value: unknown): GivenFile => {
  const d = decoderFor("given files listing")
  const body = d.exactly(value, ["id", "name", "bytes", "session", "callsign", "label", "at"])
  if (d.count(body.bytes) > GIVE_MAX_BYTES) d.fail()
  return { id: d.text(body.id), name: d.text(body.name), bytes: d.count(body.bytes), session: d.text(body.session),
    callsign: d.text(body.callsign), label: d.textOrNull(body.label), at: d.count(body.at) }
}

export const decodeGivenListing = (value: unknown): GivenListing => {
  const d = decoderFor("given files listing")
  const body = d.exactly(value, ["revision", "files"])
  return { revision: d.count(body.revision), files: d.list(body.files).map(decodeGivenFile) }
}

const DOWNLOAD_STATES: ReadonlySet<string> = new Set<DownloadState>(["downloading", "done", "failed"])

const decodeDownloadRecord = (value: unknown): DownloadRecord => {
  const d = decoderFor("downloads listing")
  const body = d.exactly(value, ["id", "give", "machine", "session", "callsign", "name", "label", "bytes", "doneBytes", "state", "cause", "path", "at"])
  const state = d.text(body.state)
  if (!DOWNLOAD_STATES.has(state)) d.fail()
  return { id: d.text(body.id), give: d.text(body.give), machine: d.text(body.machine), session: d.text(body.session), callsign: d.text(body.callsign), name: d.text(body.name),
    label: d.textOrNull(body.label), bytes: d.count(body.bytes), doneBytes: d.count(body.doneBytes), state: state as DownloadState,
    cause: d.textOrNull(body.cause), path: d.textOrNull(body.path), at: d.count(body.at) }
}

export const decodeDownloadListing = (value: unknown): DownloadListing => {
  const d = decoderFor("downloads listing")
  const body = d.exactly(value, ["downloads"])
  return { downloads: d.list(body.downloads).map(decodeDownloadRecord) }
}

export const decodeDownloadRecordAnswer = (value: unknown): DownloadRecord => decodeDownloadRecord(value)

export const decodeGivenChunk = (value: unknown): string => {
  const d = decoderFor("given file chunk")
  return d.text(d.exactly(value, ["data"]).data)
}
