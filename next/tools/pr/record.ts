import { decodeWith, list, nullable, struct, text, whole, type Decoder, type Json, type Tend } from "tend"

import type { PrRef, Refused } from "./reads"

export type Claim = { readonly tendy: string; readonly until: number }

export type Progress = { readonly by: string; readonly comment: number; readonly seed: number; readonly edits: number; readonly lines: readonly string[] }

export type PrRecord = { readonly claim: Claim | null; readonly progress: readonly Progress[] }

export const EMPTY: PrRecord = { claim: null, progress: [] }

export const RECORD_PREFIX = "pr:"

export const keyOf = (ref: PrRef): string => `${RECORD_PREFIX}${ref.owner.toLowerCase()}/${ref.repo.toLowerCase()}#${ref.number}`

const record: Decoder<PrRecord> = struct<PrRecord>({
  claim: nullable(struct<Claim>({ tendy: text, until: whole })),
  progress: list(struct<Progress>({ by: text, comment: whole, seed: whole, edits: whole, lines: list(text) })),
})

export type Kept = { readonly kind: "kept"; readonly record: PrRecord } | Refused

const unreadable = (key: string, why: string): Refused => ({
  kind: "refused",
  refusing: "invalid",
  why: `what pr keeps under ${key} does not read as this version's record (${why}), so it is left as it is: a newer pr wrote it, or it was changed by hand`,
})

export const decodeRecord = (key: string, value: Json | null): Kept => {
  if (value === null) return { kind: "kept", record: EMPTY }
  const read = decodeWith(record, value)
  return read.kind === "decoded" ? { kind: "kept", record: read.value } : unreadable(key, read.why)
}

export const readRecord = async (tend: Pick<Tend, "store">, ref: PrRef): Promise<Kept> => decodeRecord(keyOf(ref), await tend.store.get(keyOf(ref)))

const isEmpty = (kept: PrRecord): boolean => kept.claim === null && kept.progress.length === 0

export type Changed<T> = { readonly kind: "changed"; readonly record: PrRecord; readonly value: T } | Refused

export const changeAt = async <T>(tend: Pick<Tend, "store">, key: string, move: (kept: PrRecord) => { readonly record: PrRecord; readonly value: T }): Promise<Changed<T>> => {
  const outcome: { changed: Changed<T> | null } = { changed: null }
  const written = await tend.store.update(key, (now) => {
    const read = decodeRecord(key, now)
    if (read.kind === "refused") {
      outcome.changed = read
      return now
    }
    const moved = move(read.record)
    outcome.changed = { kind: "changed", record: moved.record, value: moved.value }
    return isEmpty(moved.record) ? null : moved.record
  })
  if (written.kind === "closed") return { kind: "refused", refusing: "unreachable", why: `the call ended before pr could keep ${key}; nothing was kept` }
  return outcome.changed ?? { kind: "refused", refusing: "unreachable", why: `the store did not change ${key}` }
}

export const change = <T>(tend: Pick<Tend, "store">, ref: PrRef, move: (kept: PrRecord) => { readonly record: PrRecord; readonly value: T }): Promise<Changed<T>> => changeAt(tend, keyOf(ref), move)
