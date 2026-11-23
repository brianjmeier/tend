import { useEffect, useRef, useState } from "react"

import type { Refused, Waits } from "../../../../packages/client/src/index"
import { SettingId, type ListedSetting, type RoleId, type RolesCarried, type TendyId } from "../../../../packages/protocol/src/index"
import { carryAdded, carryOf, carryRemoved, type CarriedReading, type CarryAdds, type CarryLine, type CarryRow, type CarryView, type Pair } from "../../../../packages/view/src/carrying"
import { cx, Icon } from "../kit/icons"
import { PressMenu, type MenuItem } from "../kit/menu"
import type { Notice } from "../kit/refusal"
import { pressClass } from "../kit/primitives"
import { outcomeOf } from "../outcome"
import type { Place } from "./declared"
import { isHere, shownItems } from "./edits"
import { Note } from "./note"
import { ROW } from "./row"
import type { DeclaredState } from "./use-declared"

export const ROLES_CARRY = SettingId.spelled("roles.carry")

export type ReadCarried = (garden: TendyId) => Promise<RolesCarried | Refused | Waits>

const useCarried = (read: ReadCarried, garden: TendyId, kept: string): CarriedReading => {
  const [reading, setReading] = useState<CarriedReading>({ kind: "reading" })
  useEffect(() => {
    let live = true
    void read(garden).then((answer) => {
      const outcome = outcomeOf(answer)
      if (live) setReading(outcome.kind === "answer" ? { kind: "read", carried: outcome.answer } : { kind: "refused", why: outcome.why })
    })
    return () => {
      live = false
    }
  }, [read, garden, kept])
  return reading
}

const addItems = (adds: CarryAdds, onAdd: (toolkit: CarryLine["toolkit"]) => void): readonly MenuItem[] => {
  if (adds.kind === "offers") return adds.offers.map((offer): MenuItem => ({ kind: "item", label: offer.label, onSelect: () => onAdd(offer.toolkit) }))
  return adds.kind === "none" ? [{ kind: "note", label: adds.words }] : []
}

function Line({ line, role, onRemove }: { readonly line: CarryLine; readonly role: string; readonly onRemove: (pair: Pair) => void }) {
  const removes = line.removes
  return (
    <div data-carried={line.toolkit}>
      <div className={cx(ROW, "flex-wrap pl-[24px]")}>
        <span className="min-w-[180px] flex-1 break-words">{line.name}</span>
        <span className="break-words text-meta text-muted">{line.words}</span>
        {removes === null ? null : (
          <button type="button" aria-label={`Remove ${line.name} from ${role}`} className={pressClass("ghost")} onClick={() => onRemove(removes)}>
            <Icon name="x" size={14} />
            Remove
          </button>
        )}
      </div>
      {line.fault === null ? null : <p className="m-0 break-words pb-1 pl-[24px] text-meta text-red">{line.fault}</p>}
    </div>
  )
}

function Row({ row, onAdd, onRemove }: { readonly row: CarryRow; readonly onAdd: (pair: Pair) => void; readonly onRemove: (pair: Pair) => void }) {
  const items = addItems(row.adds, (toolkit) => onAdd({ role: row.role, toolkit }))
  return (
    <div data-carries={row.role}>
      <div className={cx(ROW, "flex-wrap")}>
        <span className="flex text-muted" aria-hidden="true">
          <Icon name="users" size={14} />
        </span>
        <span className="min-w-0 flex-1 break-words font-medium">{row.name}</span>
        {items.length === 0 ? null : <PressMenu kind="quiet" label={`Add a toolkit to ${row.name}`} menuLabel={`Add a toolkit to ${row.name}`} word="Add a toolkit" icon="plus" width={280} items={items} />}
      </div>
      {row.gone === null ? null : <p className="m-0 break-words pb-1 pl-[24px] text-meta text-red">{row.gone}</p>}
      {row.lines.map((line) => (
        <Line key={`${line.words} ${line.toolkit}`} line={line} role={row.name} onRemove={onRemove} />
      ))}
    </div>
  )
}

type Pending = { readonly kind: "added" | "removed"; readonly pair: Pair; readonly before: Notice | null }

const ADD_TO_A_ROLE = "Add a toolkit to a role"

const holds = (view: CarryView, pair: Pair): boolean =>
  view.kind === "read" && view.rows.some((row) => row.role === pair.role && row.lines.some((line) => line.toolkit === pair.toolkit && line.removes !== null))

const focusAfter = (box: HTMLElement, pending: Pending): void => {
  const row = box.querySelector(`[data-carries="${pending.pair.role}"]`)
  const target =
    pending.kind === "added"
      ? row?.querySelector(`[data-carried="${pending.pair.toolkit}"] button`)
      : (row?.querySelector(":scope > div:first-child button") ?? box.querySelector(`[aria-label="${ADD_TO_A_ROLE}"]`))
  if (target instanceof HTMLElement) target.focus()
}

export function CarryRows({ listed, state, place, garden }: { readonly listed: ListedSetting; readonly state: DeclaredState; readonly place: Place; readonly garden: TendyId }) {
  const { setting } = listed
  const [adding, setAdding] = useState<RoleId | null>(null)
  const [pending, setPending] = useState<Pending | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const note = state.notes.get(setting.id) ?? null
  const reading = useCarried(place.readCarried, garden, JSON.stringify(setting.value))
  const view = carryOf(reading, garden, place.nameOf, adding)
  const own = shownItems(listed, state.edits.get(setting.id), place.here)
    .filter((item) => isHere(item.from, place.here))
    .map((item) => item.value)
  useEffect(() => {
    if (adding !== null && view.kind === "read" && view.rows.some((row) => row.role === adding && row.lines.length > 0)) setAdding(null)
  }, [adding, view])
  useEffect(() => {
    if (pending === null) return
    if (note !== pending.before && note?.tone === "error") {
      setPending(null)
      return
    }
    if (view.kind !== "read" || holds(view, pending.pair) !== (pending.kind === "added") || box.current === null) return
    focusAfter(box.current, pending)
    setPending(null)
  }, [pending, view, note])
  const add = (pair: Pair): void => {
    setPending({ kind: "added", pair, before: note })
    state.write(setting, { kind: "value", value: [...carryAdded(own, pair)] })
  }
  const remove = (pair: Pair): void => {
    setPending({ kind: "removed", pair, before: note })
    state.write(setting, { kind: "value", value: [...carryRemoved(own, pair)] })
  }
  const roleItems: readonly MenuItem[] = view.kind === "read" ? view.roles.map((one): MenuItem => ({ kind: "item", label: one.label, onSelect: () => setAdding(one.role) })) : []
  return (
    <div ref={box} data-setting={setting.id} data-carrying="">
      <div className={cx(ROW, "flex-wrap")}>
        <span className="min-w-[180px] flex-1 break-words">{setting.label}</span>
        {roleItems.length === 0 ? null : <PressMenu kind="quiet" label={ADD_TO_A_ROLE} menuLabel={ADD_TO_A_ROLE} word={ADD_TO_A_ROLE} icon="plus" width={240} items={roleItems} />}
      </div>
      {view.kind === "reading" ? <p className="m-0 py-2 text-meta text-muted">{view.words}</p> : null}
      {view.kind === "refused" ? (
        <p role="alert" className="m-0 break-words py-2 text-meta text-red">
          {view.words}
        </p>
      ) : null}
      {view.kind === "read" && view.none !== null ? <p className="m-0 py-2 text-meta text-muted">{view.none}</p> : null}
      {view.kind === "read" ? view.rows.map((row) => <Row key={row.role} row={row} onAdd={add} onRemove={remove} />) : null}
      <Note notice={state.notes.get(setting.id) ?? null} />
    </div>
  )
}
