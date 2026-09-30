/**
 * The local receipt of a station activation.
 *
 * A pin is deliberately only the pair that activation already accepted. It
 * is never watched or treated as a second source of station declarations.
 * The controller bundle is kept as a file for boot to import; its exact bytes
 * come back beside it so hosting can retain them for later view-only reloads.
 */

import { mkdir, open, readdir, readFile, rename, rm, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"

import { TEND_BUILD_ID, hasExactKeys, isRecord, isVersionFingerprint } from "../../../../packages/protocol/src/wire-vocabulary"

const PINS_DIRECTORY = "station-pins"
const PIN_FILENAME = "pin.json"
const STATION_FILENAME = "station.mjs"
const VIEW_FILENAME = "view.js"

/** A failed view keeps its builder's diagnostic, bounded so a receipt stays small. */
export const MAXIMUM_PIN_VIEW_DETAIL_LENGTH = 4096

export type StationPinView =
  | { readonly status: "built"; readonly source: string }
  | { readonly status: "absent" }
  | { readonly status: "failed"; readonly detail: string }

/** The outcome as the record stores it: built source lives in view.js. */
type StoredPinView =
  | { readonly status: "built" }
  | { readonly status: "absent" }
  | { readonly status: "failed"; readonly detail: string }

export type StationPin = {
  fingerprint: string
  activationFingerprint: string
  /** The bundle file boot imports; `stationSource` is its exact bytes. */
  stationPath: string
  stationSource: Uint8Array
  view: StationPinView
}

export type StationPinRefusal =
  | "missing"
  | "different-build"
  | "invalid"

const pinDirectory = (stateDirectory: string, directoryName: string): string =>
  join(stateDirectory, PINS_DIRECTORY, directoryName)

const errorCode = (error: unknown): unknown =>
  isRecord(error as object) ? Reflect.get(error as object, "code") : undefined

const decodePin = (value: unknown): {
  buildId: string
  fingerprint: string
  activationFingerprint: string
  view: StoredPinView
} | undefined => {
  if (
    !isRecord(value) ||
    typeof value.buildId !== "string" ||
    !isVersionFingerprint(value.fingerprint) ||
    !isVersionFingerprint(value.activationFingerprint)
  ) {
    return undefined
  }
  let view: StoredPinView
  if (hasExactKeys(value, ["buildId", "fingerprint", "activationFingerprint", "hasView"]) && typeof value.hasView === "boolean") {
    // Legacy receipts never retained failed-view diagnostics.
    view = { status: value.hasView ? "built" : "absent" }
  } else if (hasExactKeys(value, ["version", "buildId", "fingerprint", "activationFingerprint", "view"]) && value.version === 2 && isRecord(value.view)) {
    const raw = value.view
    if ((raw.status === "built" || raw.status === "absent") && hasExactKeys(raw, ["status"])) view = { status: raw.status }
    else if (raw.status === "failed" && hasExactKeys(raw, ["status", "detail"]) && typeof raw.detail === "string" && raw.detail.length <= MAXIMUM_PIN_VIEW_DETAIL_LENGTH) view = { status: "failed", detail: raw.detail }
    else return undefined
  } else return undefined
  return {
    buildId: value.buildId,
    fingerprint: value.fingerprint,
    activationFingerprint: value.activationFingerprint,
    view,
  }
}

/** Read one receipt, refusing a malformed or incompatible stored pair. */
export const readStationPin = async (input: {
  stateDirectory: string
  directoryName: string
}): Promise<{ pin: StationPin } | { refusal: StationPinRefusal }> => {
  const directory = pinDirectory(input.stateDirectory, input.directoryName)
  let raw: string
  try {
    raw = await readFile(join(directory, PIN_FILENAME), "utf8")
  } catch (error) {
    return {
      refusal: errorCode(error) === "ENOENT" ? "missing" : "invalid",
    }
  }
  let decoded: ReturnType<typeof decodePin>
  try {
    decoded = decodePin(JSON.parse(raw))
  } catch {
    return { refusal: "invalid" }
  }
  if (decoded === undefined) return { refusal: "invalid" }
  if (decoded.buildId !== TEND_BUILD_ID) return { refusal: "different-build" }
  try {
    const stationPath = join(directory, STATION_FILENAME)
    return {
      pin: {
        fingerprint: decoded.fingerprint,
        activationFingerprint: decoded.activationFingerprint,
        stationPath,
        stationSource: await readFile(stationPath),
        view: decoded.view.status === "built"
          ? { status: "built", source: await readFile(join(directory, VIEW_FILENAME), "utf8") }
          : decoded.view,
      },
    }
  } catch {
    return { refusal: "invalid" }
  }
}

/**
 * Replace one activation receipt after the new pair is already running. A
 * crash between the removal and the rename leaves no pin, which the next
 * boot already treats as an honest disk activation — narrower than the
 * window boot covers anyway, so no rollback ceremony is owed. The parent
 * is fsynced so the rename survives power loss, matching the durability
 * of the other stored generations.
 */
export const writeStationPin = async (input: {
  stateDirectory: string
  directoryName: string
  fingerprint: string
  activationFingerprint: string
  stationSource: Uint8Array
  view: StationPinView
}): Promise<void> => {
  const view: StoredPinView = input.view.status === "built" ? { status: "built" } : input.view
  const record = { version: 2, buildId: TEND_BUILD_ID, fingerprint: input.fingerprint,
    activationFingerprint: input.activationFingerprint, view }
  if (decodePin(record) === undefined) throw new Error("The station pin is invalid.")
  const root = join(input.stateDirectory, PINS_DIRECTORY)
  const target = pinDirectory(input.stateDirectory, input.directoryName)
  const staging = join(root, `.${input.directoryName}-${crypto.randomUUID()}`)
  await mkdir(staging, { recursive: true })
  try {
    await writeFile(join(staging, STATION_FILENAME), input.stationSource)
    if (input.view.status === "built") {
      await writeFile(join(staging, VIEW_FILENAME), input.view.source)
    }
    await writeFile(
      join(staging, PIN_FILENAME),
      JSON.stringify(record),
    )
    await rm(target, { recursive: true, force: true })
    await rename(staging, target)
  } catch (error) {
    await rm(staging, { recursive: true, force: true })
    throw error
  }
  const handle = await open(dirname(target), "r")
  try {
    await handle.sync()
  } finally {
    await handle.close()
  }
}

/** Remove receipts whose local source directories no longer exist. */
export const pruneStationPins = async (input: {
  stateDirectory: string
  directoryNames: ReadonlySet<string>
}): Promise<void> => {
  const root = join(input.stateDirectory, PINS_DIRECTORY)
  let names: string[]
  try {
    names = await readdir(root)
  } catch (error) {
    if (errorCode(error) === "ENOENT") return
    throw error
  }
  await Promise.all(
    names
      .filter((name) => !input.directoryNames.has(name))
      .map((name) => rm(join(root, name), { recursive: true, force: true })),
  )
}

/** Forget a receipt when the directory now belongs to another machine. */
export const removeStationPin = async (input: {
  stateDirectory: string
  directoryName: string
}): Promise<void> => {
  await rm(pinDirectory(input.stateDirectory, input.directoryName), {
    recursive: true,
    force: true,
  })
}
