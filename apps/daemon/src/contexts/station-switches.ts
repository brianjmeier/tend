import { randomUUID } from "node:crypto"
import { readFile, rename, writeFile } from "node:fs/promises"
import { join } from "node:path"

const STATIONS_FILENAME = "stations.json"
const STATIONS_VERSION = 1
const INVALID_STATIONS = "The stations record is invalid."

export type StationSwitches = {
  readonly off: ReadonlySet<string>
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const isMissingFile = (error: unknown): boolean =>
  isRecord(error) && error.code === "ENOENT"

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((entry) => typeof entry === "string")

const hasExactStationsShape = (value: Record<string, unknown>): boolean => {
  const keys = Object.keys(value)
  return keys.length === 2 && keys.includes("version") && keys.includes("off")
}

const decodeStationSwitches = (value: unknown): StationSwitches | undefined => {
  if (!isRecord(value)) return undefined
  if (!hasExactStationsShape(value)) return undefined
  if (value.version !== STATIONS_VERSION) return undefined
  if (!isStringArray(value.off)) return undefined
  return { off: new Set(value.off) }
}

export const readStationSwitches = async (
  stateDirectory: string,
): Promise<StationSwitches | undefined> => {
  let raw: string
  try {
    raw = await readFile(join(stateDirectory, STATIONS_FILENAME), "utf8")
  } catch (error) {
    if (isMissingFile(error)) return undefined
    throw new Error(INVALID_STATIONS)
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error(INVALID_STATIONS)
  }
  const decoded = decodeStationSwitches(parsed)
  if (decoded === undefined) throw new Error(INVALID_STATIONS)
  return decoded
}

export const writeStationSwitches = async (
  stateDirectory: string,
  value: StationSwitches,
): Promise<void> => {
  const path = join(stateDirectory, STATIONS_FILENAME)
  const staging = `${path}.tmp-${randomUUID()}`
  await writeFile(
    staging,
    JSON.stringify({ version: STATIONS_VERSION, off: [...value.off].sort() }),
  )
  await rename(staging, path)
}

export const firstBootSwitches = (input: {
  readonly nativeNames: readonly string[]
  readonly nativeStationsDefault: "on" | "off"
}): StationSwitches => {
  if (input.nativeStationsDefault === "on") return { off: new Set() }
  return { off: new Set(input.nativeNames) }
}
