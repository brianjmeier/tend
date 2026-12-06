import { useCallback, useEffect, useSyncExternalStore } from "react"

import type { Json, Setting, SettingId, TendyId } from "../../../../packages/protocol/src/index"
import { settingWords, waitsWords } from "../../../../packages/view/src/waiting"
import type { Ask, ChangeAnswer } from "../descriptions/acts"
import type { Notice } from "../kit/refusal"
import { ownOf, pendingEdits, without, type Edit, type Edits } from "./edits"
import type { DeclaredState, Listing } from "./use-declared"

export type GardenAt = { readonly id: TendyId; readonly name: string; readonly home: boolean }

export type Held = { readonly listing: Listing; readonly edits: Edits; readonly notes: ReadonlyMap<SettingId, Notice> }

type Reader = { held: Held; readonly heard: Set<() => void>; reads: number; moved: { readonly by: unknown } | null }

export type SettingsReaders = {
  readonly held: (garden: TendyId) => Held
  readonly subscribe: (garden: TendyId, heard: () => void) => () => void
  readonly readFor: (at: GardenAt, moved: unknown) => void
  readonly read: (at: GardenAt) => Promise<void>
  readonly write: (at: GardenAt, setting: Setting, edit: Edit) => Promise<void>
  readonly save: (at: GardenAt, setting: Setting, value: Json) => Promise<Notice | null>
  readonly note: (garden: TendyId, id: SettingId, notice: Notice | null) => void
}

const READING: Held = { listing: { kind: "reading" }, edits: new Map(), notes: new Map() }

const wasIn = (listing: Listing, id: SettingId): Json => {
  const listed = listing.kind === "read" ? listing.listed.find((one) => one.setting.id === id) : undefined
  return listed === undefined ? null : ownOf(listed)
}

const toldOf = (answer: ChangeAnswer, name: string): Notice | null => {
  if (answer.kind === "done") return null
  if (answer.kind === "waits") return { words: `${waitsWords(settingWords(name), answer.machine)}.`, tone: "info" }
  return { words: answer.why, tone: "error" }
}

export const settingsReaders = (ask: () => Ask): SettingsReaders => {
  const readers = new Map<TendyId, Reader>()
  const readerOf = (garden: TendyId): Reader => {
    const found = readers.get(garden)
    if (found !== undefined) return found
    const made: Reader = { held: READING, heard: new Set(), reads: 0, moved: null }
    readers.set(garden, made)
    return made
  }
  const change = (garden: TendyId, next: (held: Held) => Held): void => {
    const reader = readerOf(garden)
    reader.held = next(reader.held)
    for (const heard of [...reader.heard]) heard()
  }
  const read = async (at: GardenAt): Promise<void> => {
    const reader = readerOf(at.id)
    reader.reads += 1
    const mine = reader.reads
    const answer = await ask()({ kind: "readSettings", garden: at.home ? "home" : at.id })
    if (mine !== reader.reads) return
    if (answer.kind === "refused") return change(at.id, (held) => ({ ...held, listing: { kind: "refused", why: answer.why } }))
    const listed = answer.listed
    change(at.id, (held) => ({ ...held, listing: { kind: "read", listed }, edits: pendingEdits(held.edits, listed) }))
  }
  const note = (garden: TendyId, id: SettingId, notice: Notice | null): void =>
    change(garden, (held) => ({ ...held, notes: notice === null ? without(held.notes, id) : new Map(held.notes).set(id, notice) }))
  const sent = async (at: GardenAt, setting: Setting, edit: Edit): Promise<Notice | null> => {
    note(at.id, setting.id, null)
    change(at.id, (held) => ({ ...held, edits: new Map(held.edits).set(setting.id, edit) }))
    const was = wasIn(readerOf(at.id).held.listing, setting.id)
    const answer = await ask()({ kind: "changeSettings", garden: at.id, changes: [{ id: setting.id, value: edit.kind === "default" ? null : edit.value, was }] })
    const told = toldOf(answer, at.name)
    if (told !== null) change(at.id, (held) => ({ ...held, edits: held.edits.get(setting.id) === edit ? without(held.edits, setting.id) : held.edits }))
    await read(at)
    return told
  }
  return {
    held: (garden) => readerOf(garden).held,
    subscribe: (garden, heard) => {
      const reader = readerOf(garden)
      reader.heard.add(heard)
      return () => void reader.heard.delete(heard)
    },
    readFor: (at, moved) => {
      const reader = readerOf(at.id)
      if (reader.moved !== null && reader.moved.by === moved) return
      reader.moved = { by: moved }
      void read(at)
    },
    read,
    note,
    write: async (at, setting, edit) => {
      const told = await sent(at, setting, edit)
      if (told !== null) note(at.id, setting.id, told)
    },
    save: async (at, setting, value) => {
      const told = await sent(at, setting, { kind: "value", value })
      if (told === null || told.tone === "error") return told
      note(at.id, setting.id, told)
      return null
    },
  }
}

export const SECRETS_ELSEWHERE = "A secret is entered under Secrets in Settings."

export const useGardenSettings = (readers: SettingsReaders, at: GardenAt, moved: unknown): DeclaredState => {
  const subscribe = useCallback((heard: () => void) => readers.subscribe(at.id, heard), [readers, at.id])
  const held = useSyncExternalStore(subscribe, () => readers.held(at.id))
  useEffect(() => readers.readFor(at, moved), [readers, at.id, at.name, at.home, moved])
  const refuse = (setting: Setting, why: string): void => readers.note(at.id, setting.id, { words: why, tone: "error" })
  return {
    ...held,
    write: (setting, edit) => void readers.write(at, setting, edit),
    save: (setting, value) => readers.save(at, setting, value),
    giveSecret: async (setting) => {
      refuse(setting, SECRETS_ELSEWHERE)
      return false
    },
    refuse,
  }
}
