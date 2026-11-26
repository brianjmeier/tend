import { useState } from "react"

import { decodeWith, Effort, isRecord, ModelId, nullable, OWN_SIGN_IN, pickedCredential, ProgramName, REST, SettingId, type Json, type ListedSetting, type ListItem, type Picked, type PickedCredential, type PickEntry } from "../../../../packages/protocol/src/index"
import { FIELD } from "../kit/field"
import { cx, Icon } from "../kit/icons"
import { PressMenu } from "../kit/menu"
import { FOCUS_RING, IconButton, Press, pressClass, TYPED } from "../kit/primitives"
import type { Notice } from "../kit/refusal"
import { accountWords, OPENS_ON_ROUTE, pickedWords, RoutePicker, type Picks, type RouteChoice } from "../kit/route-picker"
import type { Place } from "./declared"
import type { DeclaredState } from "./use-declared"
import { AddableRows } from "./list-items"
import { allPicks, textOf, type MachinePicks } from "./machine-picks"
import { Note } from "./note"
import { kindIn, ProgramMark } from "../kit/program-mark"
import { MARK } from "./row"

export const MODELS_LADDERS = SettingId.spelled("models.ladders")

type Save = (own: readonly Json[]) => Promise<Notice | null>

type Picking = { readonly kind: "rung"; readonly at: number | null } | { readonly kind: "refusal" } | null

type Rule = { readonly field: string; readonly label: string; readonly menu: string; readonly icon: "retry" | "clock"; readonly choices: readonly { readonly value: Json; readonly words: string }[] }

export const UNCHOSEN = "Choose…"

const WARNING: Rule = {
  field: "onWarning",
  label: "Warning",
  menu: "On a warning",
  icon: "clock",
  choices: [
    { value: "stay", words: "Stay until the limit is spent" },
    { value: "handOff", words: "Write a handoff, then move" },
  ],
}

const RETURN: Rule = {
  field: "returnOnReset",
  label: "Return",
  menu: "After the reset",
  icon: "retry",
  choices: [
    { value: true, words: "Go back when the limit resets" },
    { value: false, words: "Stay on the fallback" },
  ],
}

const BACK: Rule = {
  field: "back",
  label: "Back",
  menu: "After a refusal",
  icon: "retry",
  choices: [
    { value: "nextMessage", words: "Go back on the next message" },
    { value: "stay", words: "Stay on the refusal fallback" },
  ],
}

const RULES: readonly Rule[] = [WARNING, RETURN]

const NO_REFUSAL = "None — a refused turn stops"

const fieldOf = (item: Json, field: string): Json | undefined => (isRecord(item) ? item[field] : undefined)

const ruleWords = (rule: Rule, value: Json | undefined): string => rule.choices.find((choice) => choice.value === value)?.words ?? UNCHOSEN

const RULE_ROW = "flex min-h-7 items-center gap-2 text-ui text-ink"

const RULE_LABEL = "w-[64px] flex-none text-meta text-muted"

function RuleRow({ rule, ladder, value, onChoose }: { readonly rule: Rule; readonly ladder: string; readonly value: Json | undefined; readonly onChoose: ((value: Json) => void) | null }) {
  const words = ruleWords(rule, value)
  return (
    <div data-rule={rule.field} className={RULE_ROW}>
      <span className={RULE_LABEL}>{rule.label}</span>
      {onChoose === null ? (
        <span data-rule-words="" className="min-w-0 flex-1 truncate">
          {words}
        </span>
      ) : (
        <PressMenu kind="ghost" label={`${rule.menu}, ${ladder}: ${words}`} menuLabel={`${rule.menu}, ${ladder}`} word={words} glyph={<Icon name={rule.icon} size={14} />} width={260} items={rule.choices.map((choice) => ({ kind: "item", label: choice.words, onSelect: () => onChoose(choice.value) }))} />
      )}
    </div>
  )
}

const listOf = (item: Json, field: string): readonly Json[] => {
  const value = isRecord(item) ? item[field] : undefined
  return Array.isArray(value) ? value : []
}

const pickedOf = (rung: Json): Picked | null => {
  if (!isRecord(rung)) return null
  const program = decodeWith(ProgramName, rung.program)
  const model = decodeWith(nullable(ModelId), rung.model ?? null)
  const effort = decodeWith(nullable(Effort), rung.effort ?? null)
  const credential = decodeWith(nullable(pickedCredential), rung.credential ?? null)
  if (program.kind !== "decoded" || model.kind !== "decoded" || effort.kind !== "decoded" || credential.kind !== "decoded") return null
  return { program: program.value, credential: credential.value ?? OWN_SIGN_IN, model: model.value, effort: effort.value }
}

const hasAccount = (entry: PickEntry, credential: PickedCredential): boolean => credential.kind === "own" || entry.accounts.some((one) => one.kind === credential.kind && one.name === credential.name)

export const missingAccounts = (picked: Picked | null, held: MachinePicks, machines: readonly { readonly value: string; readonly label: string }[]): readonly string[] => {
  if (picked === null || picked.credential.kind === "own") return []
  const credential = picked.credential
  return [...held.entries()].flatMap(([machine, picks]) => {
    const entry = picks.kind === "read" ? picks.pickable.entries.find((one) => one.name === picked.program) : undefined
    if (entry === undefined || hasAccount(entry, credential)) return []
    const label = machines.find((one) => one.value === machine)?.label ?? machine
    return [`${label} has no ${picked.program} ${accountWords(credential)}: a start on it is refused, and a move passes it over.`]
  })
}

function Missing({ said }: { readonly said: readonly string[] }) {
  return (
    <>
      {said.map((words) => (
        <p key={words} data-missing-account="" className="m-0 pl-7 text-meta text-red">
          {words}
        </p>
      ))}
    </>
  )
}

const rungWords = (rung: Json, entries: readonly PickEntry[]): string => {
  const picked = pickedOf(rung)
  return picked === null ? JSON.stringify(rung) : pickedWords(picked, entries)
}

const rungKind = (rung: Json, entries: readonly PickEntry[]): string | null => {
  const picked = pickedOf(rung)
  return picked === null ? null : kindIn(entries, picked.program)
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
      {...TYPED}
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

function LadderRow({ item, at, own, place, picks, held, words, save }: { readonly item: ListItem; readonly at: number | null; readonly own: readonly Json[]; readonly place: Place; readonly picks: Picks; readonly held: MachinePicks; readonly words: string; readonly save: Save }) {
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
  const [pendingRefusal, setPendingRefusal] = useState<Picked | null>(null)
  const rungsChanged = (next: readonly Json[]): void => void changed({ rungs: [...next] })
  const served = (role: string): void => void changed({ serves: serves.includes(role) ? serves.filter((one) => one !== role) : [...serves, role] })
  const onRefusal = fieldOf(item.value, "onRefusal") ?? null
  const refusalOf = (picked: Picked, back: Json): Json => {
    const sameProgram = rungs.every((rung) => fieldOf(rung, "program") === picked.program)
    const credential = picked.credential.kind === "own" && sameProgram ? null : picked.credential
    return { program: picked.program, credential, model: picked.model, effort: picked.effort, back }
  }
  const chosenRoute = (choice: RouteChoice): void => {
    const where = picking
    setPicking(null)
    if (where === null || choice.kind !== "picked") return
    if (where.kind === "refusal") {
      if (onRefusal === null) return setPendingRefusal(choice.picked)
      return void changed({ onRefusal: refusalOf(choice.picked, fieldOf(onRefusal, "back") ?? null) })
    }
    const route = { program: choice.picked.program, credential: choice.picked.credential, model: choice.picked.model, effort: choice.picked.effort }
    if (where.at === null) return rungsChanged([...rungs, route])
    rungsChanged(rungs.map((rung, index) => (index === where.at && isRecord(rung) ? { ...rung, ...route } : rung)))
  }
  const backChosen = (back: Json): void => {
    if (pendingRefusal === null) return void changed({ onRefusal: isRecord(onRefusal) ? { ...onRefusal, back } : null })
    const written = refusalOf(pendingRefusal, back)
    setPendingRefusal(null)
    void changed({ onRefusal: written })
  }
  const roleChoices = [...place.roles, { value: REST, label: "Every other role" }]
  const pickerTitle = picking === null || picking.kind === "refusal" ? `Refusal fallback of ${name}` : picking.at === null ? `New rung of ${name}` : `Rung ${picking.at + 1} of ${name}`
  const pickingRoute = picking === null ? null : picking.kind === "refusal" ? onRefusal : picking.at === null ? null : (rungs[picking.at] ?? null)
  const chosenPick = pickingRoute === null ? null : pickedOf(pickingRoute)
  const refusalShown = pendingRefusal ?? (onRefusal === null ? null : pickedOf(onRefusal))
  const refusalKind = refusalShown === null ? null : kindIn(entries, refusalShown.program)
  const missing = (picked: Picked | null): readonly string[] => missingAccounts(picked, held, place.machines)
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
          const kind = rungKind(rung, entries)
          return (
            <li key={index} data-rung="">
              <div className="flex min-h-7 items-center gap-2 text-ui text-ink">
                <span className="w-5 flex-none text-right font-mono text-fact text-faint">{index + 1}</span>
                {at === null ? (
                  <>
                    <ProgramMark kind={kind} size={14} />
                    <span data-rung-words="" className="min-w-0 flex-1 truncate">
                      {said}
                    </span>
                  </>
                ) : (
                  <>
                    <button type="button" aria-label={`Change rung ${index + 1}: ${said}`} className={cx("flex min-w-0 flex-1 cursor-pointer items-center gap-1 rounded-press border-0 bg-transparent px-1 text-left text-ui text-ink hover:bg-hover", FOCUS_RING)} onClick={() => setPicking({ kind: "rung", at: index })}>
                      <ProgramMark kind={kind} size={14} />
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
              </div>
              <Missing said={missing(pickedOf(rung))} />
            </li>
          )
        })}
      </ol>
      {at === null ? null : (
        <div className="relative pt-1">
          <Press kind="ghost" icon="plus" onClick={() => setPicking({ kind: "rung", at: null })}>
            Add a rung
          </Press>
          {picking === null ? null : (
            <RoutePicker title={pickerTitle} picks={picks} chosen={chosenPick === null ? null : { kind: "picked", picked: chosenPick }} ladders="none" opens={OPENS_ON_ROUTE} host={{ now: place.now, viewer: place.viewer, recents: place.recents }} working={false} onChoose={chosenRoute} onSettings={() => setPicking(null)} onClose={() => setPicking(null)} />
          )}
        </div>
      )}
      <div role="group" aria-label={`Rules of ${name}`} className="flex flex-col pt-1">
        <div data-rule="onRefusal" className={RULE_ROW}>
          <span className={RULE_LABEL}>Refused</span>
          {refusalShown === null ? <span className="min-w-0 flex-1 truncate text-muted">{NO_REFUSAL}</span> : null}
          {refusalShown !== null && at === null ? (
            <>
              <ProgramMark kind={refusalKind} size={14} />
              <span data-rule-words="" className="min-w-0 flex-1 truncate">
                {pickedWords(refusalShown, entries)}
              </span>
            </>
          ) : null}
          {refusalShown !== null && at !== null ? (
            <>
              <button type="button" aria-label={`Change the refusal fallback of ${name}: ${pickedWords(refusalShown, entries)}`} className={cx("flex min-w-0 flex-1 cursor-pointer items-center gap-1 rounded-press border-0 bg-transparent px-1 text-left text-ui text-ink hover:bg-hover", FOCUS_RING)} onClick={() => setPicking({ kind: "refusal" })}>
                <ProgramMark kind={refusalKind} size={14} />
                <span data-rule-words="" className="truncate">
                  {pickedWords(refusalShown, entries)}
                </span>
                <Icon name="chevron_d" size={10} />
              </button>
              <IconButton
                name="x"
                label={`Clear the refusal fallback of ${name}`}
                size={13}
                box={24}
                className=""
                onClick={() => {
                  if (pendingRefusal !== null) return setPendingRefusal(null)
                  void changed({ onRefusal: null })
                }}
              />
            </>
          ) : null}
          {refusalShown === null && at !== null ? (
            <Press kind="ghost" icon="plus" onClick={() => setPicking({ kind: "refusal" })}>
              Set refusal fallback
            </Press>
          ) : null}
        </div>
        <Missing said={missing(refusalShown)} />
        {RULES.map((rule) => (
          <RuleRow key={rule.field} rule={rule} ladder={name} value={fieldOf(item.value, rule.field)} onChoose={at === null ? null : (value) => void changed({ [rule.field]: value })} />
        ))}
        {refusalShown === null ? null : <RuleRow rule={BACK} ladder={name} value={pendingRefusal === null ? fieldOf(onRefusal, "back") : undefined} onChoose={at === null ? null : backChosen} />}
      </div>
      <Note notice={notice} />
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

const NEW_RULES: { readonly [field: string]: Json } = { onWarning: "stay", returnOnReset: true }

const servesRest = (items: readonly ListItem[]): boolean => items.some((item) => listOf(item.value, "serves").includes(REST))

function NewLadder({ starts, place, picks, restServed, onSave, onCancel }: { readonly starts: Json; readonly place: Place; readonly picks: Picks; readonly restServed: boolean; readonly onSave: (ladder: Json) => Promise<Notice | null>; readonly onCancel: () => void }) {
  const [name, setName] = useState("")
  const [rung, setRung] = useState<Picked | null>(null)
  const [serves, setServes] = useState<readonly string[]>(restServed ? [] : [REST])
  const [rules, setRules] = useState(NEW_RULES)
  const [picking, setPicking] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)
  const complete = name.trim() !== "" && rung !== null
  const roleChoices = [...place.roles, { value: REST, label: "Every other role" }]
  const save = async (): Promise<void> => {
    if (rung === null) return
    setNotice(await onSave({ ...(isRecord(starts) ? starts : {}), ...rules, name: name.trim(), rungs: [{ program: rung.program, credential: rung.credential, model: rung.model, effort: rung.effort }], serves: roleChoices.map((role) => role.value).filter((role) => serves.includes(role)) }))
  }
  const chosenRoute = (choice: RouteChoice): void => {
    setPicking(false)
    if (choice.kind === "picked") setRung(choice.picked)
  }
  const said = rung === null ? null : pickedWords(rung, entriesOf(picks))
  return (
    <div role="group" aria-label="New ladder" className="flex flex-col gap-2 border-b border-line py-2 pl-3">
      <label className="flex items-center gap-2 text-meta text-muted">
        <span className="w-[72px]">Name</span>
        <input type="text" {...TYPED} aria-label="Name" autoFocus className={cx(FIELD, "flex-1")} value={name} onChange={(event) => setName(event.currentTarget.value)} />
      </label>
      <div className="relative flex min-h-7 items-center gap-2 text-ui text-ink">
        <span className="w-[72px] flex-none text-meta text-muted">First rung</span>
        {said === null ? (
          <Press kind="quiet" icon="plus" onClick={() => setPicking(true)}>
            Choose the first rung
          </Press>
        ) : (
          <button type="button" aria-label={`Change the first rung: ${said}`} className={cx("flex min-w-0 flex-1 cursor-pointer items-center gap-1 rounded-press border-0 bg-transparent px-1 text-left text-ui text-ink hover:bg-hover", FOCUS_RING)} onClick={() => setPicking(true)}>
            <ProgramMark kind={rung === null ? null : kindIn(entriesOf(picks), rung.program)} size={14} />
            <span data-rung-words="" className="truncate">
              {said}
            </span>
            <Icon name="chevron_d" size={10} />
          </button>
        )}
        {picking ? (
          <RoutePicker title="First rung of the new ladder" picks={picks} chosen={rung === null ? null : { kind: "picked", picked: rung }} ladders="none" opens={OPENS_ON_ROUTE} host={{ now: place.now, viewer: place.viewer, recents: place.recents }} working={false} onChoose={chosenRoute} onSettings={() => setPicking(false)} onClose={() => setPicking(false)} />
        ) : null}
      </div>
      <div role="group" aria-label="Roles the new ladder serves" className="flex flex-wrap items-center gap-1">
        <span className="w-[72px] flex-none text-meta text-muted">Serves</span>
        {roleChoices.map((role) => (
          <RoleChip key={role.value} label={role.label} on={serves.includes(role.value)} onPress={() => setServes((was) => (was.includes(role.value) ? was.filter((one) => one !== role.value) : [...was, role.value]))} />
        ))}
      </div>
      <div className="flex flex-col">
        {RULES.map((rule) => (
          <RuleRow key={rule.field} rule={rule} ladder="the new ladder" value={rules[rule.field]} onChoose={(value) => setRules((was) => ({ ...was, [rule.field]: value }))} />
        ))}
      </div>
      <Note notice={notice} />
      <div className="flex items-center gap-2">
        <button type="button" className={pressClass("primary")} disabled={!complete} onClick={() => void save()}>
          <Icon name="check" size={14} />
          Save
        </button>
        <Press kind="ghost" icon="x" onClick={onCancel}>
          Cancel
        </Press>
      </div>
    </div>
  )
}

export function LadderRows({ listed, state, place, picks, words }: { readonly listed: ListedSetting; readonly state: DeclaredState; readonly place: Place; readonly picks: MachinePicks; readonly words: (item: ListItem) => string }) {
  const offered = allPicks(picks)
  return (
    <AddableRows
      listed={listed}
      state={state}
      place={place}
      addLabel="Add a ladder"
      row={({ item, at, own, save }) => <LadderRow item={item} at={at} own={own} place={place} picks={offered} held={picks} words={words(item)} save={save} />}
      adding={({ starts, onSave, onCancel }) => <NewLadder starts={starts} place={place} picks={offered} restServed={servesRest(listed.items ?? [])} onSave={onSave} onCancel={onCancel} />}
    />
  )
}
