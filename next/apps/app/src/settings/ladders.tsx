import { useState } from "react"

import { decodeWith, Effort, isRecord, ModelId, nullable, ProgramName, RoleId, SettingId, type Json, type ListedSetting, type ListItem, type Picked, type PickEntry } from "../../../../packages/protocol/src/index"
import { cx, Icon } from "../kit/icons"
import { FOCUS_RING, IconButton, Press, pressClass } from "../kit/primitives"
import type { Notice } from "../kit/refusal"
import { OPENS_ON_ROUTE, pickedWords, RoutePicker, type Picks, type RouteChoice } from "../kit/route-picker"
import type { DeclaredState, Place } from "./declared"
import { isHere, shownItems } from "./edits"
import { allPicks, textOf, type MachinePicks } from "./machine-picks"
import { Note } from "./note"
import { FIELD } from "./programs"
import { MARK, ROW } from "./row"

export const MODELS_LADDERS = SettingId.spelled("models.ladders")

const EVERY_OTHER = RoleId.spelled("rest")

const OWN_SIGN_IN: Json = { kind: "own" }

type Save = (own: readonly Json[]) => Promise<Notice | null>

type Picking = { readonly at: number | null } | null

const listOf = (item: Json, field: string): readonly Json[] => {
  const value = isRecord(item) ? item[field] : undefined
  return Array.isArray(value) ? value : []
}

const pickedOf = (rung: Json): Picked | null => {
  if (!isRecord(rung)) return null
  const program = decodeWith(ProgramName, rung.program)
  const model = decodeWith(nullable(ModelId), rung.model ?? null)
  const effort = decodeWith(nullable(Effort), rung.effort ?? null)
  if (program.kind !== "decoded" || model.kind !== "decoded" || effort.kind !== "decoded") return null
  return { program: program.value, model: model.value, effort: effort.value }
}

const rungWords = (rung: Json, entries: readonly PickEntry[]): string => {
  const picked = pickedOf(rung)
  return picked === null ? JSON.stringify(rung) : pickedWords(picked, entries)
}

const entriesOf = (picks: Picks): readonly PickEntry[] => (picks.kind === "read" ? picks.pickable.entries : [])

const moved = <T,>(list: readonly T[], from: number, to: number): readonly T[] => {
  const next = [...list]
  const [taken] = next.splice(from, 1)
  next.splice(to, 0, taken!)
  return next
}

function NameField({ value, onCommit }: { readonly value: string; readonly onCommit: (name: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = (): void => {
    if (draft !== null && draft.trim() !== "" && draft !== value) onCommit(draft.trim())
    setDraft(null)
  }
  return (
    <input
      type="text"
      aria-label="Ladder name"
      className={cx(FIELD, "w-[200px] font-medium")}
      value={draft ?? value}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !event.nativeEvent.isComposing) commit()
      }}
    />
  )
}

function RoleChip({ label, on, onPress }: { readonly label: string; readonly on: boolean; readonly onPress: () => void }) {
  return (
    <button type="button" aria-pressed={on} className={cx(pressClass(on ? "quiet" : "ghost"), on && "bg-selected")} onClick={onPress}>
      <Icon name={on ? "check" : "plus"} size={12} />
      {label}
    </button>
  )
}

function LadderRow({ item, at, own, place, picks, words, save }: { readonly item: ListItem; readonly at: number | null; readonly own: readonly Json[]; readonly place: Place; readonly picks: Picks; readonly words: string; readonly save: Save }) {
  const [notice, setNotice] = useState<Notice | null>(null)
  const [picking, setPicking] = useState<Picking>(null)
  const name = textOf(item.value, "name")
  const rungs = listOf(item.value, "rungs")
  const serves = listOf(item.value, "serves").filter((one): one is string => typeof one === "string")
  const entries = entriesOf(picks)
  const changed = async (change: { readonly [field: string]: Json }): Promise<void> => {
    if (at === null) return
    setNotice(await save(own.map((one, index) => (index === at && isRecord(one) ? { ...one, ...change } : one))))
  }
  const rungsChanged = (next: readonly Json[]): void => void changed({ rungs: [...next] })
  const served = (role: string): void => void changed({ serves: serves.includes(role) ? serves.filter((one) => one !== role) : [...serves, role] })
  const chosenRung = (choice: RouteChoice): void => {
    const where = picking
    setPicking(null)
    if (where === null || choice.kind !== "picked") return
    const route = { program: choice.picked.program, model: choice.picked.model, effort: choice.picked.effort }
    if (where.at === null) return rungsChanged([...rungs, { ...route, credential: OWN_SIGN_IN }])
    rungsChanged(rungs.map((rung, index) => (index === where.at && isRecord(rung) ? { ...rung, ...route } : rung)))
  }
  const roleChoices = [...place.roles, { value: EVERY_OTHER, label: "Every other role" }]
  const pickerTitle = picking === null || picking.at === null ? `New rung of ${name}` : `Rung ${picking.at + 1} of ${name}`
  const pickingRung = picking === null || picking.at === null ? null : (rungs[picking.at] ?? null)
  const chosenPick = pickingRung === null ? null : pickedOf(pickingRung)
  return (
    <li data-ladder={name} className="border-b border-line py-2 pl-3">
      <div className="flex min-h-7 items-center gap-3 text-ui text-ink">
        {at === null ? <span className="min-w-0 flex-1 truncate font-medium">{name}</span> : <NameField value={name} onCommit={(next) => void changed({ name: next })} />}
        <span className="flex-1" />
        {at === null ? <span className={MARK}>{words}</span> : <IconButton name="trash" label={`Remove ${name}`} size={14} box={24} className="" onClick={() => void save(own.filter((_, index) => index !== at)).then(setNotice)} />}
      </div>
      <div role="group" aria-label={`Roles ${name} serves`} className="flex flex-wrap items-center gap-1 pt-1">
        <span className="pr-1 text-meta text-muted">Serves</span>
        {at === null
          ? roleChoices.filter((role) => serves.includes(role.value)).map((role) => <span key={role.value} className="text-meta text-ink">{role.label}</span>)
          : roleChoices.map((role) => <RoleChip key={role.value} label={role.label} on={serves.includes(role.value)} onPress={() => served(role.value)} />)}
      </div>
      <ol aria-label={`Rungs of ${name}`} className="m-0 list-none p-0 pt-1">
        {rungs.map((rung, index) => {
          const said = rungWords(rung, entries)
          return (
            <li key={index} data-rung="" className="flex min-h-7 items-center gap-2 text-ui text-ink">
              <span className="w-5 flex-none text-right font-mono text-fact text-faint">{index + 1}</span>
              {at === null ? (
                <span data-rung-words="" className="min-w-0 flex-1 truncate">
                  {said}
                </span>
              ) : (
                <>
                  <button type="button" aria-label={`Change rung ${index + 1}: ${said}`} className={cx("flex min-w-0 flex-1 cursor-pointer items-center gap-1 rounded-press border-0 bg-transparent px-1 text-left text-ui text-ink hover:bg-hover", FOCUS_RING)} onClick={() => setPicking({ at: index })}>
                    <span data-rung-words="" className="truncate">
                      {said}
                    </span>
                    <Icon name="chevron_d" size={10} />
                  </button>
                  <MoveButton name="up" label={`Move rung ${index + 1} up`} disabled={index === 0} onPress={() => rungsChanged(moved(rungs, index, index - 1))} />
                  <MoveButton name="down" label={`Move rung ${index + 1} down`} disabled={index === rungs.length - 1} onPress={() => rungsChanged(moved(rungs, index, index + 1))} />
                  <IconButton name="x" label={`Remove rung ${index + 1}`} size={13} box={24} className="" onClick={() => rungsChanged(rungs.filter((_, other) => other !== index))} />
                </>
              )}
            </li>
          )
        })}
      </ol>
      {at === null ? null : (
        <div className="relative pt-1">
          <Press kind="ghost" icon="plus" onClick={() => setPicking({ at: null })}>
            Add a rung
          </Press>
          {picking === null ? null : (
            <RoutePicker title={pickerTitle} picks={picks} chosen={chosenPick === null ? null : { kind: "picked", picked: chosenPick }} ladders="none" opens={OPENS_ON_ROUTE} host={{ now: place.now, viewer: place.viewer, recents: place.recents }} working={false} onChoose={chosenRung} onSettings={() => setPicking(null)} onClose={() => setPicking(null)} />
          )}
        </div>
      )}
      <Note notice={notice ?? undefined} />
    </li>
  )
}

function MoveButton({ name, label, disabled, onPress }: { readonly name: "up" | "down"; readonly label: string; readonly disabled: boolean; readonly onPress: () => void }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} className={cx("inline-flex size-6 flex-none cursor-pointer items-center justify-center rounded-press border-0 bg-transparent p-0 text-muted enabled:hover:bg-hover disabled:cursor-default disabled:opacity-40", FOCUS_RING)} onClick={onPress}>
      <Icon name={name} size={13} />
    </button>
  )
}

function NewLadder({ starts, onSave, onCancel }: { readonly starts: Json; readonly onSave: (ladder: Json) => Promise<Notice | null>; readonly onCancel: () => void }) {
  const [name, setName] = useState("")
  const [notice, setNotice] = useState<Notice | null>(null)
  const save = async (): Promise<void> => setNotice(await onSave({ ...(isRecord(starts) ? starts : {}), name: name.trim() }))
  return (
    <div role="group" aria-label="New ladder" className="flex flex-col gap-2 border-b border-line py-2 pl-3">
      <label className="flex items-center gap-2 text-meta text-muted">
        <span className="w-[72px]">Name</span>
        <input type="text" aria-label="Name" autoFocus className={cx(FIELD, "flex-1")} value={name} onChange={(event) => setName(event.currentTarget.value)} />
      </label>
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

export function LadderRows({ listed, state, place, picks, words }: { readonly listed: ListedSetting; readonly state: DeclaredState; readonly place: Place; readonly picks: MachinePicks; readonly words: (item: ListItem) => string }) {
  const { setting } = listed
  const [adding, setAdding] = useState(false)
  const items = shownItems(listed, state.edits.get(setting.id), place.here)
  const own = items.filter((item) => isHere(item.from, place.here)).map((item) => item.value)
  const starts = setting.control.kind === "list" ? setting.control.starts : {}
  const save: Save = (next) => state.save(setting, next)
  const offered = allPicks(picks)
  const added = async (ladder: Json): Promise<Notice | null> => {
    const told = await save([...own, ladder])
    if (told === null) setAdding(false)
    return told
  }
  return (
    <div data-setting={setting.id}>
      <div className={ROW}>
        <span className="min-w-[180px] flex-1 truncate">{setting.label}</span>
        {adding ? null : (
          <Press kind="quiet" icon="plus" onClick={() => setAdding(true)}>
            Add a ladder
          </Press>
        )}
      </div>
      <ul aria-label={setting.label} className="m-0 list-none p-0">
        {items.map((item, index) => (
          <LadderRow key={`${index}-${textOf(item.value, "name")}`} item={item} at={isHere(item.from, place.here) ? index : null} own={own} place={place} picks={offered} words={words(item)} save={save} />
        ))}
      </ul>
      {adding ? <NewLadder starts={starts} onSave={added} onCancel={() => setAdding(false)} /> : null}
      <Note notice={state.notes.get(setting.id)} />
    </div>
  )
}
