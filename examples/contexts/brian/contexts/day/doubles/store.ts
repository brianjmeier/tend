import { join } from "node:path"

import { ensurePrivateDirectory, readPrivateJson, stateRoot, writePrivateJson } from "../lib/private-state"
import { claimSignals, decodeDoubleClaimBook, EMPTY_DOUBLE_CLAIMS, type DoubleClaimBook } from "./claims"
import type { AfkWindow } from "../afk"
import type { DayWorkerFeed } from "../lib/day-worker-feed"

const FILE = "double-claims.json"
const PRIVATE = "Day's double claim root is not private owned state."
const SHAPE = "Day's double claims are malformed."
const queues = new Map<string, Promise<void>>()

export const dayDoubleRoot = (environment: Readonly<Record<string, string | undefined>> = process.env, namespace = "day"): string =>
  stateRoot(environment, namespace, "doubles")

export const readDoubleClaimBook = async (root: string): Promise<DoubleClaimBook> => {
  const directory = await ensurePrivateDirectory(root, PRIVATE)
  const value = await readPrivateJson(join(directory, FILE), { maxBytes: 4 * 1_048_576, stateError: PRIVATE, shapeError: SHAPE })
  return value === undefined ? EMPTY_DOUBLE_CLAIMS : decodeDoubleClaimBook(value)
}

export const saveDoubleClaimBook = async (root: string, book: DoubleClaimBook): Promise<void> => {
  const directory = await ensurePrivateDirectory(root, PRIVATE)
  await writePrivateJson(directory, FILE, book)
}

/** Persist newly claimed signals before returning them to any work scheduler. */
export const claimAndSave = async (root: string, feed: DayWorkerFeed, openWindow: Pick<AfkWindow, "epoch" | "from"> | undefined) => {
  const previous = queues.get(root) ?? Promise.resolve()
  let release!: () => void
  const turn = new Promise<void>((resolve) => { release = resolve })
  const queued = previous.then(() => turn)
  queues.set(root, queued)
  await previous
  try {
    const before = await readDoubleClaimBook(root)
    const result = claimSignals(before, feed, openWindow)
    if (result.book !== before) await saveDoubleClaimBook(root, result.book)
    return result
  } finally {
    release()
    if (queues.get(root) === queued) queues.delete(root)
  }
}
