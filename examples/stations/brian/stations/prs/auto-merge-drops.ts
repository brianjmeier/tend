import { isRecord } from "./lib/decode"
import { MERGE_METHODS, type MergeMethod } from "./facts"

/** Auto merge GitHub turned off when Tend drafted or retargeted a PR, kept until the requeue lane turns it back on. */
export type DroppedBy = "draft" | "base"
export type DroppedAutoMerge = { method: MergeMethod; by: DroppedBy; at: number; refusal: string | null }

const DONE: Readonly<Record<DroppedBy, string>> = { draft: "drafted", base: "retargeted" }
const INVALID = "Invalid dropped auto merge file."

export const droppedPath = (statePath: string): string => `${statePath}.dropped-auto-merge.json`
export const droppedText = (dropped: ReadonlyMap<number, DroppedAutoMerge>): string => JSON.stringify({ version: 1, dropped: Object.fromEntries(dropped) })

const isDropped = (value: unknown): value is DroppedAutoMerge => isRecord(value)
  && MERGE_METHODS.some((method) => method === value.method)
  && (value.by === "draft" || value.by === "base")
  && typeof value.at === "number"
  && (value.refusal === null || typeof value.refusal === "string")

export const readDropped = (text: string | null): Map<number, DroppedAutoMerge> => {
  if (text === null) return new Map()
  const value = JSON.parse(text) as { version?: unknown; dropped?: unknown }
  if (value.version !== 1 || !isRecord(value.dropped)) throw new Error(INVALID)
  const dropped = new Map<number, DroppedAutoMerge>()
  for (const [key, each] of Object.entries(value.dropped)) {
    const pr = Number(key)
    if (!Number.isSafeInteger(pr) || pr <= 0 || !isDropped(each)) throw new Error(INVALID)
    dropped.set(pr, each)
  }
  return dropped
}

export const droppedWords = (dropped: DroppedAutoMerge): string => [
  `auto merge was on before Tend ${DONE[dropped.by]} it; it is off now`,
  ...(dropped.refusal === null ? [] : [`GitHub refused to turn it back on: ${dropped.refusal}`]),
].join(" · ")
