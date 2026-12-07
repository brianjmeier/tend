import { useState } from "react"

import type { Call, Refused, Waits } from "../../../../packages/client/src/index"
import type { Answer, Json, ListedSetting, Setting, SettingId } from "../../../../packages/protocol/src/index"
import { changeAnswerOf, settingsAnswerOf } from "../answers"
import type { Confirmed } from "../kit/confirm"
import type { Notice } from "../kit/refusal"
import { noticeOf } from "../outcome"
import type { Edit, Edits } from "./edits"
import { settingsStore, useHeld, type AsksFirst, type KeepSecret, type SettingsSource } from "./readers"

export type Listing = { readonly kind: "reading" } | { readonly kind: "read"; readonly listed: readonly ListedSetting[] } | { readonly kind: "refused"; readonly why: string }

export type ReadListing = () => Promise<readonly ListedSetting[] | Refused | Waits>

export type WriteSetting = (id: SettingId, value: Json | null, was: Json) => Promise<Answer | Refused | Waits>

export type Written = Edit | { readonly kind: "confirmed"; readonly edit: Edit; readonly by: Confirmed }

export type DeclaredState = {
  readonly listing: Listing
  readonly edits: Edits
  readonly notes: ReadonlyMap<SettingId, Notice>
  readonly write: (setting: Setting, written: Written) => Promise<Notice | null>
  readonly save: (setting: Setting, value: Json) => Promise<Notice | null>
  readonly replaceSecret: (setting: Setting, value: string) => Promise<boolean>
  readonly refuse: (setting: Setting, why: string) => void
}

export const secretKept =
  (call: Call): KeepSecret =>
  async (id, value) =>
    noticeOf(await call("settings.secret", { id, value }))

export const useDeclared = (keep: KeepSecret, writeSetting: WriteSetting, name: string, readListing: ReadListing, asks: AsksFirst): DeclaredState => {
  const [store] = useState(settingsStore)
  const source: SettingsSource = {
    key: name,
    name,
    read: async () => settingsAnswerOf(await readListing()),
    change: async ({ id, value, was }) => changeAnswerOf(await writeSetting(id, value, was)),
  }
  return useHeld(store, source, readListing, keep, asks)
}

export const only = (state: DeclaredState, keeps: (listed: ListedSetting) => boolean): DeclaredState =>
  state.listing.kind === "read" ? { ...state, listing: { kind: "read", listed: state.listing.listed.filter(keeps) } } : state
