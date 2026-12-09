import { sameJson, type Json, type ProposedRow, type ProposedSettings, type TendyId } from "../../../../../../packages/protocol/src/index"
import type { Hold } from "../../../asks/answering"
import { heldOf, isLeftOut, type Chosen } from "../../../../../../packages/view/src/asks"
import { Press } from "../../../kit/primitives"
import { JsonCode } from "../../../settings/json-code"
import type { Edit } from "../../../settings/edits"
import { standsApart } from "./by-kind"
import { FromLive, HeldSettingRow, useListed, type SettingsAt } from "./settingrow"

type SettingRow = Extract<ProposedRow, { readonly kind: "setting" }>

type SecretRow = Extract<ProposedRow, { readonly kind: "secret" }>

export const SECRET_TYPED = "Typed by you just now, kept for every garden when you pick Change"

export const SECRET_LEFT_OUT = "Left out: nothing is kept"

const editOf = (value: Json): Edit => (value === null ? { kind: "default" } : { kind: "value", value })

const valueOf = (edit: Edit, row: SettingRow, above: Json): Json => {
  if (edit.kind === "value") return edit.value
  return row.value !== null && sameJson(row.value, above) ? row.value : null
}

function HeldRow({ at, garden, row, value, onHold }: { readonly at: SettingsAt; readonly garden: TendyId; readonly row: SettingRow; readonly value: Json; readonly onHold: Hold }) {
  const listed = useListed(at, garden, row.id)
  const changed = !sameJson(value, row.value)
  return (
    <div data-held-row={row.id} data-changed-by-you={changed ? "" : undefined} className="flex min-w-0 flex-col pb-2 [&_[data-setting]]:border-b-0">
      <HeldSettingRow at={at} garden={garden} id={row.id} held={{ edit: editOf(value), onEdit: (edit) => onHold(row, valueOf(edit, row, listed === null ? null : listed.aboveValue)) }} />
      {listed !== null && standsApart(listed) ? (
        changed ? <p className="m-0 pt-1 text-meta font-medium text-accent-text">Changed by you</p> : null
      ) : listed !== null && listed.setting.control.kind === "json" ? (
        <div className="-mt-1 flex min-w-0 flex-col gap-1">
          <span className="text-meta text-muted">Now</span>
          <JsonCode value={listed.setting.value} />
        </div>
      ) : (
        <p className="m-0 -mt-1 text-meta text-muted [overflow-wrap:anywhere]">
          {`Now ${row.now}`}
          {changed ? <span className="font-medium text-accent-text"> · changed by you</span> : null}
        </p>
      )}
    </div>
  )
}

function HeldSecret({ row, left, onHold }: { readonly row: SecretRow; readonly left: boolean; readonly onHold: Hold }) {
  return (
    <div data-held-row={row.id} data-left-out={left ? "" : undefined} className="flex min-w-0 flex-col gap-1 py-2">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <span className="min-w-0 flex-1 break-words text-row-title font-semibold text-ink">{row.label}</span>
        <Press kind="ghost" icon={left ? "undo" : "x"} onClick={() => onHold(row, left ? true : null)}>
          {left ? "Keep it" : "Leave out"}
        </Press>
      </div>
      <p className="m-0 -mt-1 text-meta text-muted">{left ? SECRET_LEFT_OUT : SECRET_TYPED}</p>
      {row.why === null ? null : (
        <p role="alert" className="m-0 text-meta text-amber [overflow-wrap:anywhere]">
          {row.why}
        </p>
      )}
    </div>
  )
}

export function HeldSettings({ settings, chosen, onHold }: { readonly settings: ProposedSettings; readonly chosen: Chosen; readonly onHold: Hold }) {
  return (
    <div data-held-settings={settings.garden} className="flex min-w-0 flex-col divide-y divide-line rounded-press bg-amber-wash px-2">
      <FromLive>
        {(at) =>
          settings.rows.map((row) =>
            row.kind === "setting" ? (
              <HeldRow key={row.id} at={at} garden={settings.garden} row={row} value={heldOf(chosen, row)} onHold={onHold} />
            ) : (
              <HeldSecret key={row.id} row={row} left={isLeftOut(chosen, row)} onHold={onHold} />
            ),
          )
        }
      </FromLive>
    </div>
  )
}
