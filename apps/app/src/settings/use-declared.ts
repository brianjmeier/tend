import { useCallback, useEffect, useRef, useState } from "react"

import type { Call, Refused, Waits } from "../../../../packages/client/src/index"
import type { Answer, Json, ListedSetting, ListItem, Setting, SettingId } from "../../../../packages/protocol/src/index"
import { procedureWords } from "../../../../packages/view/src/waiting"
import type { Notice } from "../kit/refusal"
import { noticeOf, outcomeOf, toldOf } from "../outcome"
import { pendingEdits, without, type Edit, type Edits } from "./edits"

export type Listing = { readonly kind: "reading" } | { readonly kind: "read"; readonly listed: readonly ListedSetting[] } | { readonly kind: "refused"; readonly why: string }

export type ReadListing = () => Promise<readonly ListedSetting[] | Refused | Waits>

export type WriteSetting = (id: SettingId, value: Json | null, was: Json) => Promise<Answer | Refused | Waits>

const sameFrom = (one: ListItem["from"], other: ListItem["from"]): boolean => JSON.stringify(one) === JSON.stringify(other)

export const ownOf = (listed: ListedSetting): Json => {
  if (!listed.chosen) return null
  return listed.items === null ? listed.setting.value : listed.items.filter((item) => sameFrom(item.from, listed.from)).map((item) => item.value)
}

const wasIn = (listing: Listing, id: SettingId): Json => {
  const listed = listing.kind === "read" ? listing.listed.find((one) => one.setting.id === id) : undefined
  return listed === undefined ? null : ownOf(listed)
}

export type DeclaredState = {
  readonly listing: Listing
  readonly edits: Edits
  readonly notes: ReadonlyMap<SettingId, Notice>
  readonly write: (setting: Setting, edit: Edit) => void
  readonly save: (setting: Setting, value: Json) => Promise<Notice | null>
  readonly giveSecret: (setting: Setting, value: string | null) => Promise<boolean>
  readonly refuse: (setting: Setting, why: string) => void
}

export const useDeclared = (call: Call, writeSetting: WriteSetting, name: string, readListing: ReadListing): DeclaredState => {
  const [listing, setListing] = useState<Listing>({ kind: "reading" })
  const [edits, setEdits] = useState<Edits>(new Map())
  const [notes, setNotes] = useState<ReadonlyMap<SettingId, Notice>>(new Map())
  const note = (setting: Setting, notice: Notice): void => setNotes((held) => new Map(held).set(setting.id, notice))
  const reads = useRef(0)
  const read = useCallback(async (): Promise<void> => {
    reads.current += 1
    const mine = reads.current
    const outcome = outcomeOf(await readListing())
    if (mine !== reads.current) return
    if (outcome.kind !== "answer") return setListing({ kind: "refused", why: outcome.why })
    const listed = outcome.answer
    setListing({ kind: "read", listed })
    setEdits((held) => pendingEdits(held, listed))
  }, [readListing])
  useEffect(() => void read(), [read])
  const sent = async (setting: Setting, edit: Edit): Promise<Notice | null> => {
    setNotes((held) => without(held, setting.id))
    setEdits((held) => new Map(held).set(setting.id, edit))
    const answer = await writeSetting(setting.id, edit.kind === "default" ? null : edit.value, wasIn(listing, setting.id))
    const told = toldOf(answer, procedureWords("settings.write", name))
    if (told !== null) setEdits((held) => (held.get(setting.id) === edit ? without(held, setting.id) : held))
    await read()
    return told
  }
  const write = async (setting: Setting, edit: Edit): Promise<void> => {
    const told = await sent(setting, edit)
    if (told !== null) note(setting, told)
  }
  const save = async (setting: Setting, value: Json): Promise<Notice | null> => {
    const told = await sent(setting, { kind: "value", value })
    if (told === null || told.tone === "error") return told
    note(setting, told)
    return null
  }
  const giveSecret = async (setting: Setting, value: string | null): Promise<boolean> => {
    setNotes((held) => without(held, setting.id))
    const why = noticeOf(await call("settings.secret", { id: setting.id, value }))
    if (why !== null) note(setting, { words: why, tone: "error" })
    await read()
    return why === null
  }
  return {
    listing,
    edits,
    notes,
    write: (setting, edit) => void write(setting, edit),
    save,
    giveSecret,
    refuse: (setting, why) => note(setting, { words: why, tone: "error" }),
  }
}

export const only = (state: DeclaredState, keeps: (id: SettingId) => boolean): DeclaredState =>
  state.listing.kind === "read" ? { ...state, listing: { kind: "read", listed: state.listing.listed.filter((listed) => keeps(listed.setting.id)) } } : state
