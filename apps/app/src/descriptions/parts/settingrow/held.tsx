import type { Json, ProposedRow, ProposedSettings, TendyId } from "../../../../../../packages/protocol/src/index"
import type { Hold } from "../../../asks/answering"
import { heldOf, type Chosen } from "../../../../../../packages/view/src/asks"
import type { Data } from "../../../../../../packages/view/src/index"
import { valueWords, type Names } from "../../../../../../packages/view/src/setting-words"
import type { Edit } from "../../../settings/edits"
import { useLive } from "../../live"
import { FromLive, HeldSettingRow, useListed, type SettingsAt } from "./settingrow"

type SettingRow = Extract<ProposedRow, { readonly kind: "setting" }>

const editOf = (value: Json): Edit => (value === null ? { kind: "default" } : { kind: "value", value })

const valueOf = (edit: Edit): Json => (edit.kind === "value" ? edit.value : null)

const namesIn = (data: Data): Names => ({
  role: (id) => data.roles.find((one) => one.id === id)?.name ?? null,
  toolkit: (id) => data.tendies.flatMap((one) => one.holds?.toolkits ?? []).find((one) => one.toolkit === id)?.name ?? null,
  component: () => null,
})

function HeldRow({ at, garden, row, value, onHold }: { readonly at: SettingsAt; readonly garden: TendyId; readonly row: SettingRow; readonly value: Json; readonly onHold: Hold }) {
  const listed = useListed(at, garden, row.id)
  const names = namesIn(useLive().data)
  const now = listed === null ? null : valueWords(listed.setting.control, listed.setting.value, names)
  const changed = JSON.stringify(value) !== JSON.stringify(row.value)
  return (
    <div data-held-row={row.id} data-changed-by-you={changed ? "" : undefined} className="flex min-w-0 flex-col pb-2 [&_[data-setting]>div]:border-b-0">
      <HeldSettingRow at={at} garden={garden} id={row.id} held={{ edit: editOf(value), onEdit: (edit) => onHold(row, valueOf(edit)) }} />
      {now === null && !changed ? null : (
        <p className="m-0 -mt-1 text-meta text-muted [overflow-wrap:anywhere]">
          {now === null ? null : `Now ${now}`}
          {changed ? <span className="font-medium text-accent-text">{now === null ? "Changed by you" : " · changed by you"}</span> : null}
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
              <p key={row.line} data-held-row="" className="m-0 py-2 text-ui text-ink [overflow-wrap:anywhere]">
                {row.line}
              </p>
            ),
          )
        }
      </FromLive>
    </div>
  )
}
