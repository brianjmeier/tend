import { useEffect, useState } from "react"

import type { Refused, Waits } from "../../../../packages/client/src/index"
import { SettingId, type ListedSetting, type RoleId, type RolesStarted, type TendyId } from "../../../../packages/protocol/src/index"
import { startPicked, startRemoved, startsOf, type StartLine, type StartPair, type StartRow, type StartsReading } from "../../../../packages/view/src/starting"
import { cx, Icon } from "../kit/icons"
import { menuGroups, PressMenu, type MenuItem } from "../kit/menu"
import { pressClass } from "../kit/primitives"
import { outcomeOf } from "../outcome"
import type { Place } from "./declared"
import { isHere, shownItems } from "./edits"
import { Note } from "./note"
import { ROW } from "./row"
import type { DeclaredState } from "./use-declared"

export const ROLES_BOARD = SettingId.spelled("roles.board")

export type ReadStarts = (garden: TendyId) => Promise<RolesStarted | Refused | Waits>

const CHOOSE_FOR_A_ROLE = "Choose a board for a role"

const useStarts = (read: ReadStarts, garden: TendyId, kept: string): StartsReading => {
  const [reading, setReading] = useState<StartsReading>({ kind: "reading" })
  useEffect(() => {
    let live = true
    void read(garden).then((answer) => {
      const outcome = outcomeOf(answer)
      if (live) setReading(outcome.kind === "answer" ? { kind: "read", started: outcome.answer } : { kind: "refused", why: outcome.why })
    })
    return () => {
      live = false
    }
  }, [read, garden, kept])
  return reading
}

function Line({ line, role, onRemove }: { readonly line: StartLine; readonly role: string; readonly onRemove: (pair: StartPair) => void }) {
  const removes = line.removes
  const note = line.note
  return (
    <div data-kept={line.component}>
      <div className={cx(ROW, "flex-wrap pl-[24px]")}>
        <span className="min-w-[180px] flex-1 break-words">{line.label}</span>
        <span className="break-words text-meta text-muted">{line.words}</span>
        {removes === null ? null : (
          <button type="button" aria-label={`Remove ${line.label} from ${role}`} className={pressClass("ghost")} onClick={() => onRemove(removes)}>
            <Icon name="x" size={14} />
            Remove
          </button>
        )}
      </div>
      {note === null ? null : <p className={cx("m-0 break-words pb-1 pl-[24px] text-meta", note.tone === "fault" ? "text-red" : "text-muted")}>{note.words}</p>}
    </div>
  )
}

function Row({ row, onPick, onRemove }: { readonly row: StartRow; readonly onPick: (pair: StartPair) => void; readonly onRemove: (pair: StartPair) => void }) {
  const label = `Choose the board ${row.name} starts from`
  const items = menuGroups(
    ...row.picks.map((group) =>
      group.map((pick): MenuItem => (pick.chosen ? { kind: "glyph", label: pick.label, icon: "check", onSelect: () => onPick({ role: row.role, component: pick.component }) } : { kind: "item", label: pick.label, onSelect: () => onPick({ role: row.role, component: pick.component }) })),
    ),
  )
  return (
    <div data-starts={row.role}>
      <div className={cx(ROW, "flex-wrap")}>
        <span className="flex text-muted" aria-hidden="true">
          <Icon name="users" size={14} />
        </span>
        <span className="min-w-0 flex-1 break-words font-medium">{row.name}</span>
        {items.length === 0 ? null : <PressMenu kind="ghost" label={label} menuLabel={label} word={row.word} icon="chevron_d" width={300} items={items} />}
      </div>
      {row.gone === null ? null : <p className="m-0 break-words pb-1 pl-[24px] text-meta text-red">{row.gone}</p>}
      {row.said === null ? null : (
        <p data-starts-said="" className="m-0 break-words pb-1 pl-[24px] text-meta text-muted">
          {row.said}
        </p>
      )}
      {row.lines.map((line) => (
        <Line key={`${line.words} ${line.component}`} line={line} role={row.name} onRemove={onRemove} />
      ))}
    </div>
  )
}

export function StartRows({ listed, state, place, garden }: { readonly listed: ListedSetting; readonly state: DeclaredState; readonly place: Place; readonly garden: TendyId }) {
  const { setting } = listed
  const [adding, setAdding] = useState<RoleId | null>(null)
  const reading = useStarts(place.readStarts, garden, JSON.stringify(setting.value))
  const view = startsOf(reading, garden, place.nameOf, adding)
  const own = shownItems(listed, state.edits.get(setting.id), place.here)
    .filter((item) => isHere(item.from, place.here))
    .map((item) => item.value)
  useEffect(() => {
    if (adding !== null && view.kind === "read" && view.rows.some((row) => row.role === adding && row.lines.length > 0)) setAdding(null)
  }, [adding, view])
  const pick = (pair: StartPair): void => state.write(setting, { kind: "value", value: [...startPicked(own, pair)] })
  const remove = (pair: StartPair): void => state.write(setting, { kind: "value", value: [...startRemoved(own, pair)] })
  const roleItems: readonly MenuItem[] = view.kind === "read" ? view.roles.map((one): MenuItem => ({ kind: "item", label: one.label, onSelect: () => setAdding(one.role) })) : []
  return (
    <div data-setting={setting.id} data-starting-read={view.kind === "read" ? "" : undefined}>
      <div className={cx(ROW, "flex-wrap")}>
        <span className="min-w-[180px] flex-1 break-words">{setting.label}</span>
        {roleItems.length === 0 ? null : <PressMenu kind="quiet" label={CHOOSE_FOR_A_ROLE} menuLabel={CHOOSE_FOR_A_ROLE} word={CHOOSE_FOR_A_ROLE} icon="plus" width={240} items={roleItems} />}
      </div>
      {view.kind === "reading" ? <p className="m-0 py-2 text-meta text-muted">{view.words}</p> : null}
      {view.kind === "refused" ? (
        <p role="alert" className="m-0 break-words py-2 text-meta text-red">
          {view.words}
        </p>
      ) : null}
      {view.kind === "read" && view.none !== null ? <p className="m-0 py-2 text-meta text-muted">{view.none}</p> : null}
      {view.kind === "read" ? view.rows.map((row) => <Row key={row.role} row={row} onPick={pick} onRemove={remove} />) : null}
      <Note notice={state.notes.get(setting.id) ?? null} />
    </div>
  )
}
