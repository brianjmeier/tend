/**
 * The local receipt of a context activation.
 *
 * A pin is deliberately only the pair that activation already accepted. It
 * is never watched or treated as a second source of context declarations.
 */

import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { TEND_BUILD_ID } from "./wire-vocabulary"

const PINS_DIRECTORY = "context-pins"
const PIN_FILENAME = "pin.json"
const CONTEXT_FILENAME = "context.mjs"
const VIEW_FILENAME = "view.js"

export type ContextPin = {
  fingerprint: string
  activationFingerprint: string
  viewFingerprint: string | null
  contextPath: string
  contextSource: Uint8Array
  viewSource: string | null
}

export type ContextPinRefusal =
  | "missing"
  | "different-build"
  | "invalid"

const pinDirectory = (stateDirectory: string, directoryName: string): string =>
  join(stateDirectory, PINS_DIRECTORY, directoryName)

const isFingerprint = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= 256 &&
  /\S/.test(value)

const decodePin = (value: unknown): {
  buildId: string
  fingerprint: string
  activationFingerprint: string
  viewFingerprint: string | null
} | undefined => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return undefined
  }
  const record = value as Record<string, unknown>
  if (
    Object.keys(record).length !== 4 ||
    !Object.hasOwn(record, "buildId") ||
    !Object.hasOwn(record, "fingerprint") ||
    !Object.hasOwn(record, "activationFingerprint") ||
    !Object.hasOwn(record, "viewFingerprint") ||
    typeof record.buildId !== "string" ||
    !isFingerprint(record.fingerprint) ||
    !isFingerprint(record.activationFingerprint) ||
    (record.viewFingerprint !== null &&
      (!isFingerprint(record.viewFingerprint) ||
        record.viewFingerprint !== record.fingerprint))
  ) {
    return undefined
  }
  return {
    buildId: record.buildId,
    fingerprint: record.fingerprint,
    activationFingerprint: record.activationFingerprint,
    viewFingerprint: record.viewFingerprint,
  }
}

/** Read one receipt, refusing a malformed or incompatible stored pair. */
export const readContextPin = async (input: {
  stateDirectory: string
  directoryName: string
}): Promise<{ pin: ContextPin } | { refusal: ContextPinRefusal }> => {
  const directory = pinDirectory(input.stateDirectory, input.directoryName)
  let decoded: ReturnType<typeof decodePin>
  try {
    decoded = decodePin(JSON.parse(await readFile(join(directory, PIN_FILENAME), "utf8")))
  } catch {
    return { refusal: "missing" }
  }
  if (decoded === undefined) return { refusal: "invalid" }
  if (decoded.buildId !== TEND_BUILD_ID) return { refusal: "different-build" }
  try {
    const [contextSource, viewSource] = await Promise.all([
      readFile(join(directory, CONTEXT_FILENAME)),
      decoded.viewFingerprint === null
        ? Promise.resolve(null)
        : readFile(join(directory, VIEW_FILENAME), "utf8"),
    ])
    return {
      pin: {
        fingerprint: decoded.fingerprint,
        activationFingerprint: decoded.activationFingerprint,
        viewFingerprint: decoded.viewFingerprint,
        contextPath: join(directory, CONTEXT_FILENAME),
        contextSource,
        viewSource,
      },
    }
  } catch {
    return { refusal: "invalid" }
  }
}

/** Replace one activation receipt after the new pair is already running. */
export const writeContextPin = async (input: {
  stateDirectory: string
  directoryName: string
  fingerprint: string
  activationFingerprint: string
  viewFingerprint: string | null
  contextSource: Uint8Array
  viewSource: string | null
}): Promise<void> => {
  const root = join(input.stateDirectory, PINS_DIRECTORY)
  const target = pinDirectory(input.stateDirectory, input.directoryName)
  const staging = join(root, `.${input.directoryName}-${crypto.randomUUID()}`)
  const previous = join(root, `.${input.directoryName}-previous-${crypto.randomUUID()}`)
  await mkdir(staging, { recursive: true })
  try {
    await writeFile(join(staging, CONTEXT_FILENAME), input.contextSource)
    if (input.viewSource !== null) {
      await writeFile(join(staging, VIEW_FILENAME), input.viewSource)
    }
    await writeFile(
      join(staging, PIN_FILENAME),
      JSON.stringify({
        buildId: TEND_BUILD_ID,
        fingerprint: input.fingerprint,
        activationFingerprint: input.activationFingerprint,
        viewFingerprint: input.viewFingerprint,
      }),
    )
    let movedPrevious = false
    try {
      await rename(target, previous)
      movedPrevious = true
    } catch (error) {
      if (!(typeof error === "object" && error !== null && Reflect.get(error, "code") === "ENOENT")) {
        throw error
      }
    }
    try {
      await rename(staging, target)
    } catch (error) {
      if (movedPrevious) await rename(previous, target)
      throw error
    }
    if (movedPrevious) await rm(previous, { recursive: true, force: true })
  } finally {
    await rm(staging, { recursive: true, force: true })
  }
}

/** Remove receipts whose local source directories no longer exist. */
export const pruneContextPins = async (input: {
  stateDirectory: string
  directoryNames: ReadonlySet<string>
}): Promise<void> => {
  const root = join(input.stateDirectory, PINS_DIRECTORY)
  let names: string[]
  try {
    names = await readdir(root)
  } catch (error) {
    if (typeof error === "object" && error !== null && Reflect.get(error, "code") === "ENOENT") return
    throw error
  }
  await Promise.all(
    names
      .filter((name) => !input.directoryNames.has(name))
      .map((name) => rm(join(root, name), { recursive: true, force: true })),
  )
}

/** Forget a receipt when the directory now belongs to another machine. */
export const removeContextPin = async (input: {
  stateDirectory: string
  directoryName: string
}): Promise<void> => {
  await rm(pinDirectory(input.stateDirectory, input.directoryName), {
    recursive: true,
    force: true,
  })
}
