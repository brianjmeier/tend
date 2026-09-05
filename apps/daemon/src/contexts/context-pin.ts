/**
 * The local receipt of a context activation.
 *
 * A pin is deliberately only the pair that activation already accepted. It
 * is never watched or treated as a second source of context declarations.
 * The controller bundle is kept as a file for boot to import, never read
 * back into memory here — a restored activation is already pinned, so its
 * bytes have no second consumer.
 */

import { mkdir, open, readdir, readFile, rename, rm, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"

import { TEND_BUILD_ID, hasExactKeys, isRecord, isVersionFingerprint } from "../../../../packages/protocol/src/wire-vocabulary"

const PINS_DIRECTORY = "context-pins"
const PIN_FILENAME = "pin.json"
const CONTEXT_FILENAME = "context.mjs"
const VIEW_FILENAME = "view.js"

export type ContextPin = {
  fingerprint: string
  activationFingerprint: string
  contextPath: string
  viewSource: string | null
}

export type ContextPinRefusal =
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
  hasView: boolean
} | undefined => {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [
      "buildId",
      "fingerprint",
      "activationFingerprint",
      "hasView",
    ]) ||
    typeof value.buildId !== "string" ||
    !isVersionFingerprint(value.fingerprint) ||
    !isVersionFingerprint(value.activationFingerprint) ||
    typeof value.hasView !== "boolean"
  ) {
    return undefined
  }
  return {
    buildId: value.buildId,
    fingerprint: value.fingerprint,
    activationFingerprint: value.activationFingerprint,
    hasView: value.hasView,
  }
}

/** Read one receipt, refusing a malformed or incompatible stored pair. */
export const readContextPin = async (input: {
  stateDirectory: string
  directoryName: string
}): Promise<{ pin: ContextPin } | { refusal: ContextPinRefusal }> => {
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
    return {
      pin: {
        fingerprint: decoded.fingerprint,
        activationFingerprint: decoded.activationFingerprint,
        contextPath: join(directory, CONTEXT_FILENAME),
        viewSource: decoded.hasView
          ? await readFile(join(directory, VIEW_FILENAME), "utf8")
          : null,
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
export const writeContextPin = async (input: {
  stateDirectory: string
  directoryName: string
  fingerprint: string
  activationFingerprint: string
  contextSource: Uint8Array
  viewSource: string | null
}): Promise<void> => {
  const root = join(input.stateDirectory, PINS_DIRECTORY)
  const target = pinDirectory(input.stateDirectory, input.directoryName)
  const staging = join(root, `.${input.directoryName}-${crypto.randomUUID()}`)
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
        hasView: input.viewSource !== null,
      }),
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
export const pruneContextPins = async (input: {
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
export const removeContextPin = async (input: {
  stateDirectory: string
  directoryName: string
}): Promise<void> => {
  await rm(pinDirectory(input.stateDirectory, input.directoryName), {
    recursive: true,
    force: true,
  })
}
