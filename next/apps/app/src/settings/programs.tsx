import { useState } from "react"

import { isRecord, SettingId, type Json, type ListedSetting, type ListItem } from "../../../../packages/protocol/src/index"
import { KINDS, takesPasses } from "../../../../packages/programs/src/entries"
import { ageOf } from "../../../../packages/view/src/fill"
import { cx } from "../kit/icons"
import { FOCUS_RING, IconButton, Press } from "../kit/primitives"
import type { Notice } from "../kit/refusal"
import { failedLast, type Picks } from "../kit/route-picker"
import { Segmented } from "../kit/segmented"
import { Switch } from "../kit/switch"
import type { DeclaredState, Place } from "./declared"
import { isHere, shownItems } from "./edits"
import { textOf, type MachinePicks } from "./machine-picks"
import { Note } from "./note"
import { MARK, ROW } from "./row"

export const PROGRAMS = SettingId.spelled("programs")

const PASSES_LABEL = "Environment variables passed on"

export const FIELD = cx("h-7 min-w-0 rounded-press border border-line-strong bg-card px-2 font-sans text-ui text-ink outline-none", FOCUS_RING)

export const countWords = (count: number): string => (count === 1 ? "1 model" : `${count} models`)

const passesOf = (item: Json): readonly string[] => {
  const passes = isRecord(item) ? item.passes : undefined
  return Array.isArray(passes) ? passes.filter((one): one is string => typeof one === "string") : []
}

const splitPasses = (words: string): readonly string[] => words.split(/\s+/).filter((one) => one !== "")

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

function PassesField({ name, value, onCommit }: { readonly name: string; readonly value: readonly string[]; readonly onCommit: (passes: readonly string[]) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const shown = value.join(" ")
  const commit = (): void => {
    if (draft !== null && draft !== shown) onCommit(splitPasses(draft))
    setDraft(null)
  }
  return (
    <label className="flex items-center gap-2 text-meta text-muted">
      <span>{PASSES_LABEL}</span>
      <input
        type="text"
        aria-label={`What ${name} passes on`}
        className={cx(FIELD, "flex-1 font-mono text-meta")}
        value={draft ?? shown}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing) commit()
        }}
      />
    </label>
  )
}

function ProgramRow({ item, at, own, place, picks, now, words, save }: { readonly item: ListItem; readonly at: number | null; readonly own: readonly Json[]; readonly place: Place; readonly picks: MachinePicks; readonly now: number; readonly words: string; readonly save: Save }) {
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
        <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
        {at === null ? <span className={MARK}>{words}</span> : null}
        {at === null ? <span className={MARK}>{on ? "on" : "off"}</span> : <Switch label={`${name} is ${on ? "on" : "off"}`} on={on} onFlip={(next) => changed({ on: next })} />}
        {at === null ? null : <IconButton name="trash" label={`Remove ${name}`} size={14} box={24} className="" onClick={() => void written(own.filter((_, index) => index !== at))} />}
      </div>
      <div className="truncate text-meta text-muted">{[kind, machineName(place, machine), textOf(item.value, "executable")].join(" · ")}</div>
      <p role="status" className={cx("m-0 text-meta", state.failed ? "text-red" : "text-faint")}>
        {state.words}
      </p>
      {takesPasses(kind) && at !== null ? <PassesField name={name} value={passesOf(item.value)} onCommit={(passes) => changed({ passes: [...passes] })} /> : null}
      <Note notice={notice ?? undefined} />
    </li>
  )
}

type Adding = { readonly name: string; readonly kind: string; readonly machine: string; readonly path: string; readonly passes: string }

function NewProgram({ starts, place, onSave, onCancel }: { readonly starts: Json; readonly place: Place; readonly onSave: (entry: Json) => Promise<Notice | null>; readonly onCancel: () => void }) {
  const [draft, setDraft] = useState<Adding>({ name: "", kind: "", machine: "", path: "", passes: "" })
  const [notice, setNotice] = useState<Notice | null>(null)
  const edit = (change: Partial<Adding>): void => setDraft((was) => ({ ...was, ...change }))
  const save = async (): Promise<void> => {
    const base = isRecord(starts) ? starts : {}
    const entry: Json = { ...base, name: draft.name.trim(), kind: draft.kind, machine: draft.machine, executable: draft.path.trim(), ...(takesPasses(draft.kind) ? { passes: [...splitPasses(draft.passes)] } : {}) }
    setNotice(await onSave(entry))
  }
  return (
    <div role="group" aria-label="New program" className="flex flex-col gap-2 border-b border-line py-2 pl-3">
      <label className="flex items-center gap-2 text-meta text-muted">
        <span className="w-[72px]">Name</span>
        <input type="text" aria-label="Name" autoFocus className={cx(FIELD, "flex-1")} value={draft.name} onChange={(event) => edit({ name: event.currentTarget.value })} />
      </label>
      <div className="flex items-center gap-2 text-meta text-muted">
        <span className="w-[72px]">Kind</span>
        <Segmented label="Kind" value={draft.kind} options={KINDS.map((kind) => ({ value: kind, label: kind }))} onChange={(kind) => edit({ kind })} />
      </div>
      <div className="flex items-center gap-2 text-meta text-muted">
        <span className="w-[72px]">Machine</span>
        <Segmented label="Machine" value={draft.machine} options={place.machines} onChange={(machine) => edit({ machine })} />
      </div>
      <label className="flex items-center gap-2 text-meta text-muted">
        <span className="w-[72px]">Path</span>
        <input type="text" aria-label="Path" className={cx(FIELD, "flex-1 font-mono text-meta")} value={draft.path} placeholder="/usr/local/bin/…" onChange={(event) => edit({ path: event.currentTarget.value })} />
      </label>
      {takesPasses(draft.kind) ? (
        <label className="flex items-center gap-2 text-meta text-muted">
          <span>{PASSES_LABEL}</span>
          <input type="text" aria-label="What it passes on" className={cx(FIELD, "flex-1 font-mono text-meta")} value={draft.passes} onChange={(event) => edit({ passes: event.currentTarget.value })} />
        </label>
      ) : null}
      <Note notice={notice ?? undefined} />
      <div className="flex items-center gap-2">
        <Press kind="primary" icon="check" onClick={() => void save()}>
          Save
        </Press>
        <Press kind="ghost" icon="x" onClick={onCancel}>
          Cancel
        </Press>
      </div>
    </div>
  )
}

export function ProgramRows({ listed, state, place, picks, now, words }: { readonly listed: ListedSetting; readonly state: DeclaredState; readonly place: Place; readonly picks: MachinePicks; readonly now: number; readonly words: (item: ListItem) => string }) {
  const { setting } = listed
  const [adding, setAdding] = useState(false)
  const items = shownItems(listed, state.edits.get(setting.id), place.here)
  const own = items.filter((item) => isHere(item.from, place.here)).map((item) => item.value)
  const starts = setting.control.kind === "list" ? setting.control.starts : {}
  const save: Save = (next) => state.save(setting, next)
  const added = async (entry: Json): Promise<Notice | null> => {
    const told = await save([...own, entry])
    if (told === null) setAdding(false)
    return told
  }
  return (
    <div data-setting={setting.id}>
      <div className={ROW}>
        <span className="min-w-[180px] flex-1 truncate">{setting.label}</span>
        {adding ? null : (
          <Press kind="quiet" icon="plus" onClick={() => setAdding(true)}>
            Add a program
          </Press>
        )}
      </div>
      <ul aria-label={setting.label} className="m-0 list-none p-0">
        {items.map((item, index) => (
          <ProgramRow key={`${index}-${textOf(item.value, "name")}`} item={item} at={isHere(item.from, place.here) ? index : null} own={own} place={place} picks={picks} now={now} words={words(item)} save={save} />
        ))}
      </ul>
      {adding ? <NewProgram starts={starts} place={place} onSave={added} onCancel={() => setAdding(false)} /> : null}
      <Note notice={state.notes.get(setting.id)} />
    </div>
  )
}
