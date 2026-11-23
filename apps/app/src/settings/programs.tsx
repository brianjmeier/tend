import { useState } from "react"

import { isRecord, SettingId, type Json, type ListedSetting, type ListItem } from "../../../../packages/protocol/src/index"
import { ageOf } from "../../../../packages/view/src/age"
import { kindCalledOf } from "../../../../packages/view/src/item-fields"
import type { ProgramsRead } from "../../../../packages/view/src/set-up"
import { cx } from "../kit/icons"
import { FOCUS_RING, IconButton } from "../kit/primitives"
import type { Notice } from "../kit/refusal"
import { failedLast, type Picks } from "../kit/route-picker"
import { Switch } from "../kit/switch"
import type { Place } from "./declared"
import type { DeclaredState } from "./use-declared"
import { AddableRows } from "./list-items"
import { ItemEntry, NOTHING_FIXED, offersOf, useReadings } from "./item-entry"
import { textOf, type MachinePicks } from "./machine-picks"
import { Note } from "./note"
import { MARK } from "./row"

export const PROGRAMS = SettingId.spelled("programs")

export const FIELD = cx("h-7 min-w-0 rounded-press border border-line-strong bg-card px-2 font-sans text-ui text-ink outline-none", FOCUS_RING)

export const countWords = (count: number): string => (count === 1 ? "1 model" : `${count} models`)

const stateWords = (picks: Picks | undefined, name: string, now: number): { readonly words: string; readonly failed: boolean } => {
  if (picks === undefined || picks.kind === "reading") return { words: "Reading what it offers…", failed: false }
  if (picks.kind === "refused") return { words: `What it offers could not be read: ${picks.why}`, failed: true }
  const models = picks.pickable.entries.find((entry) => entry.name === name)?.models ?? null
  if (models === null) return { words: "Not asked for its models yet", failed: false }
  if (failedLast(models) && models.failed !== null) return { words: `Its last ask for models failed: ${models.failed.why}`, failed: true }
  const listed = models.listed
  return listed === null ? { words: "Not asked for its models yet", failed: false } : { words: `Offers ${countWords(listed.models.length)} · checked ${ageOf(listed.at, now)} ago`, failed: false }
}

const machineName = (place: Place, machine: string): string => place.machines.find((one) => one.value === machine)?.label ?? machine

type Save = (own: readonly Json[]) => Promise<Notice | null>

function ProgramRow({ item, at, own, place, picks, found, now, words, save }: { readonly item: ListItem; readonly at: number | null; readonly own: readonly Json[]; readonly place: Place; readonly picks: MachinePicks; readonly found: ReadonlyMap<string, ProgramsRead>; readonly now: number; readonly words: string; readonly save: Save }) {
  const [notice, setNotice] = useState<Notice | null>(null)
  const name = textOf(item.value, "name")
  const kind = textOf(item.value, "kind")
  const machine = textOf(item.value, "machine")
  const on = isRecord(item.value) && item.value.on === true
  const state = stateWords(picks.get(machine), name, now)
  const written = async (next: readonly Json[]): Promise<void> => setNotice(await save(next))
  const changed = (change: { readonly [field: string]: Json }): void => {
    if (at !== null) void written(own.map((one, index) => (index === at && isRecord(one) ? { ...one, ...change } : one)))
  }
  return (
    <li data-program={name} className="border-b border-line py-[6px] pl-3">
      <div className="flex min-h-7 items-center gap-3 text-ui text-ink">
        <span className="min-w-0 flex-1 break-words font-medium">{name}</span>
        {at === null ? <span className={MARK}>{words}</span> : null}
        {at === null ? <span className={MARK}>{on ? "on" : "off"}</span> : <Switch label={`${name} is ${on ? "on" : "off"}`} on={on} onFlip={(next) => changed({ on: next })} />}
        {at === null ? null : <IconButton name="trash" label={`Remove ${name}`} size={14} box={24} className="" onClick={() => void written(own.filter((_, index) => index !== at))} />}
      </div>
      <div className="break-words text-meta text-muted">{[kindCalledOf(found.get(machine), kind), machineName(place, machine), textOf(item.value, "executable")].join(" · ")}</div>
      <p role="status" className={cx("m-0 text-meta", state.failed ? "text-red" : "text-faint")}>
        {state.words}
      </p>
      <Note notice={notice} />
    </li>
  )
}

export function ProgramRows({ listed, state, place, picks, now, words }: { readonly listed: ListedSetting; readonly state: DeclaredState; readonly place: Place; readonly picks: MachinePicks; readonly now: number; readonly words: (item: ListItem) => string }) {
  const found = useReadings((listed.items ?? []).map((item) => textOf(item.value, "machine")), place.programsOn)
  return (
    <AddableRows
      listed={listed}
      state={state}
      place={place}
      addLabel="Add a program"
      row={({ item, at, own, save }) => <ProgramRow item={item} at={at} own={own} place={place} picks={picks} found={found} now={now} words={words(item)} save={save} />}
      adding={({ starts, onSave, onCancel }) => (listed.setting.control.kind === "list" ? <ItemEntry label="New program" fields={listed.setting.control.fields} fixed={NOTHING_FIXED} start={starts} offers={offersOf(place)} onSave={onSave} onCancel={onCancel} /> : null)}
    />
  )
}
