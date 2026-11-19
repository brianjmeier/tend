import { decodeWith, paletteHistoryOf, paletteRuns, withRun, type Json, type PaletteHistory, type PaletteRun, type PaletteRunRecord } from "../../../../packages/protocol/src/index"
import type { Clock } from "../../../../packages/world/src/index"
import { parsePartKey, type PartKey, type Writer } from "../state/index"

export type PaletteRead = { readonly kind: "read"; readonly history: PaletteHistory } | { readonly kind: "refused"; readonly why: string }

export type PaletteRecorded = { readonly kind: "recorded" } | { readonly kind: "refused"; readonly why: string }

export type PaletteRuns = {
  read(): PaletteRead
  record(run: PaletteRun): Promise<PaletteRecorded>
}

const KEY = parsePartKey("palette/runs") as PartKey

const unreadable = (why: string): string => `The ⌘K history kept as ${KEY} does not read: ${why}. Move it aside to start over; Tend leaves it as it is.`

type Held = { readonly kind: "read"; readonly runs: readonly PaletteRunRecord[] } | { readonly kind: "refused"; readonly why: string }

const heldIn = (writer: Writer): Held => {
  const part = writer.doc().part(KEY)
  if (part === null) return { kind: "read", runs: [] }
  const read = decodeWith(paletteRuns, part)
  return read.kind === "refused" ? { kind: "refused", why: unreadable(read.why) } : { kind: "read", runs: read.value }
}

export const openPaletteRuns = (writer: Writer, clock: Pick<Clock, "now">): PaletteRuns => {
  let chain: Promise<unknown> = Promise.resolve()
  const serial = <T>(work: () => Promise<T>): Promise<T> => {
    const next = chain.then(work)
    chain = next.catch(() => undefined)
    return next
  }
  return {
    read: () => {
      const held = heldIn(writer)
      return held.kind === "refused" ? held : { kind: "read", history: paletteHistoryOf(held.runs) }
    },
    record: (run) =>
      serial(async (): Promise<PaletteRecorded> => {
        const held = heldIn(writer)
        if (held.kind === "refused") return held
        const runs = withRun(held.runs, { row: run.row, query: run.query, at: clock.now() })
        await writer.commit(() => new Map<PartKey, Json | null>([[KEY, runs as unknown as Json]]))
        return { kind: "recorded" }
      }),
  }
}
