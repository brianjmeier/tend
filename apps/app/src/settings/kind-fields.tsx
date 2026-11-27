import type { ReactNode } from "react"

import type { FieldControl, Json, RoleId, SelectOption } from "../../../../packages/protocol/src/index"
import type { Choice } from "../../../../packages/view/src/index"
import { machinePicksOf, momentOf, momentShownOf, rolePicksOf, type Picks } from "../../../../packages/view/src/item-fields"
import { countShownOf, hostPicksOf, lengthOf, lengthPartsOf } from "../../../../packages/view/src/setting-kinds"
import { cx, Icon } from "../kit/icons"
import { PressMenu, type MenuItem } from "../kit/menu"
import { ProgramMark } from "../kit/program-mark"
import { NumberField } from "../kit/number-field"
import { FOCUS_RING } from "../kit/primitives"
import { Segmented } from "../kit/segmented"
import { Switch } from "../kit/switch"
import { FolderField, type FolderPlace } from "./folder-picker"
import { useHosts, type ReadHosts } from "./use-hosts"


export type FieldPlace = {
  readonly machines: readonly Choice<string>[]
  readonly roles: readonly Choice<RoleId>[]
  readonly timeZone: string
  readonly folders: FolderPlace
  readonly hosts: ReadHosts
}

export const FIELD = cx("h-7 min-w-0 rounded-press border border-line-strong bg-card px-2 font-sans text-ui text-ink outline-none", FOCUS_RING)

const SEGMENTED_MOST = 4

const CHOOSE_ONE = "Choose one"

const HOURS_MOST = 9_999

const optionWords = (options: readonly SelectOption[], value: string): string => (value === "" ? CHOOSE_ONE : (options.find((option) => option.value === value)?.words ?? value))

export function SelectField({ label, options, value, onChoose }: { readonly label: string; readonly options: readonly SelectOption[]; readonly value: string; readonly onChoose: (value: string) => void }) {
  if (options.length <= SEGMENTED_MOST) return <Segmented label={label} value={value} options={options.map((option) => ({ value: option.value, label: option.words }))} onChange={onChoose} />
  return <PressMenu kind="ghost" label={label} menuLabel={label} word={optionWords(options, value)} glyph={<Icon name="chevron_d" size={14} />} width={200} items={options.map((option) => ({ kind: "item", label: option.words, onSelect: () => onChoose(option.value) }))} />
}

function DurationField({ label, value, onCommit }: { readonly label: string; readonly value: Json; readonly onCommit: (value: number) => void }) {
  const parts = lengthPartsOf(value)
  return (
    <span className="inline-flex items-center gap-2">
      <NumberField label={`Hours: ${label}`} value={parts.hours} least={0} most={HOURS_MOST} unit="hours" onCommit={(hours) => onCommit(lengthOf({ ...parts, hours }))} />
      <NumberField label={`Minutes: ${label}`} value={parts.minutes} least={0} most={59} unit="minutes" onCommit={(minutes) => onCommit(lengthOf({ ...parts, minutes }))} />
    </span>
  )
}

function SshHostField({ label, value, read, onChoose }: { readonly label: string; readonly value: Json; readonly read: ReadHosts; readonly onChoose: (host: string) => void }) {
  const picks = hostPicksOf(useHosts(read), value)
  const items: readonly MenuItem[] = [
    ...picks.rows.map((row): MenuItem => (row.chosen ? { kind: "glyph", label: row.host, icon: "check", onSelect: () => onChoose(row.host) } : { kind: "item", label: row.host, onSelect: () => onChoose(row.host) })),
    ...picks.notes.map((words): MenuItem => ({ kind: "note", label: words })),
  ]
  return <PressMenu kind="ghost" label={label} menuLabel={label} word={picks.word} glyph={<Icon name="machine" size={14} />} width={260} items={items} />
}

export const pickItems = <V,>(picks: Picks<V>, onChoose: (value: V) => void): readonly MenuItem[] => [
  ...picks.rows.map((row): MenuItem => (row.chosen ? { kind: "glyph", label: row.label, icon: "check", onSelect: () => onChoose(row.value) } : { kind: "item", label: row.label, onSelect: () => onChoose(row.value) })),
  ...(picks.rows.length === 0 ? picks.notes.map((words): MenuItem => ({ kind: "note", label: words })) : []),
]

export const kindItems = (picks: Picks<string>, onChoose: (value: string) => void): readonly MenuItem[] => [
  ...picks.rows.map((row): MenuItem => ({ kind: "marked", label: row.label, mark: <ProgramMark kind={row.value} size={14} />, chosen: row.chosen, onSelect: () => onChoose(row.value) })),
  ...(picks.rows.length === 0 ? picks.notes.map((words): MenuItem => ({ kind: "note", label: words })) : []),
]

export function PickNotes({ notes }: { readonly notes: readonly string[] }) {
  if (notes.length === 0) return null
  return (
    <span role="status" className="basis-full break-words text-meta text-muted">
      {notes.join(" ")}
    </span>
  )
}

function MomentField({ label, value, timeZone, onChoose }: { readonly label: string; readonly value: Json; readonly timeZone: string; readonly onChoose: (value: string) => void }) {
  return <input type="datetime-local" aria-label={label} className={FIELD} value={momentShownOf(value, timeZone)} onChange={(event) => onChoose(momentOf(event.currentTarget.value, timeZone))} />
}

export type Drawing = { readonly label: string; readonly control: FieldControl; readonly value: Json; readonly place: FieldPlace; readonly onChoose: (value: Json) => void }

export const pickedField = ({ label, control, value, place, onChoose }: Drawing): ReactNode | null => {
  if (control.kind === "count") {
    const count = countShownOf(value, control)
    return <NumberField label={label} value={count.value} least={count.least} most={count.most} unit={null} onCommit={onChoose} />
  }
  if (control.kind === "duration") return <DurationField label={label} value={value} onCommit={onChoose} />
  if (control.kind === "sshHost") return <SshHostField label={label} value={value} read={place.hosts} onChoose={onChoose} />
  if ((control.kind === "folder" || control.kind === "repository") && place.folders.kind === "on") return <FolderField label={label} value={value} takes={control.kind} place={place.folders} onChoose={onChoose} />
  if (control.kind === "select") return <SelectField label={label} options={control.options} value={typeof value === "string" ? value : ""} onChoose={onChoose} />
  if (control.kind === "toggle") return <Switch label={label} on={value === true} onFlip={onChoose} />
  if (control.kind === "moment") return <MomentField label={label} value={value} timeZone={place.timeZone} onChoose={onChoose} />
  if (control.kind === "machine") {
    const picks = machinePicksOf(place.machines, value)
    return (
      <>
        <PressMenu kind="ghost" label={label} menuLabel={label} word={picks.word} glyph={<Icon name="machine" size={14} />} width={240} items={pickItems(picks, onChoose)} />
        <PickNotes notes={picks.notes} />
      </>
    )
  }
  if (control.kind === "role") {
    const picks = rolePicksOf(place.roles, control.none, value)
    return (
      <>
        <PressMenu kind="ghost" label={label} menuLabel={label} word={picks.word} glyph={<Icon name="users" size={14} />} width={240} items={pickItems(picks, onChoose)} />
        <PickNotes notes={picks.notes} />
      </>
    )
  }
  return null
}
