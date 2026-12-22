import {
  heardAbove,
  sameJson,
  type Json,
  type ListedSetting,
  type TendyId,
} from "../../../../../../packages/protocol/src/index";
import { heldOf } from "../../../../../../packages/view/src/asks";
import type { HeldDrawing, Hold } from "../../../asks/answering";
import {
  CriticalWhy,
  HeldRows,
  HeldSecret,
  SaidEffect,
  SaidRow,
  WholeValue,
  type SettingRow,
} from "../../../asks/said-settings";
import { Fold } from "../../../kit/fold";
import { JsonCode } from "../../../settings/json-code";
import { Was } from "../../../settings/declared";
import { takesUnheard, type Edit } from "../../../settings/edits";
import { savedRow } from "../../../settings/asked-change";
import type { HeldWas } from "../../../settings/row-at";
import { drawnAsValue, rowSaysAll, standsApart } from "./by-kind";
import {
  FromLive,
  HeldSettingRow,
  useListed,
  type SettingsAt,
} from "./settingrow";

const editOf = (value: Json): Edit =>
  value === null ? { kind: "default" } : { kind: "value", value };

const valueOf = (edit: Edit, row: SettingRow, above: Json): Json => {
  if (edit.kind === "value") return edit.value;
  return row.value !== null && sameJson(row.value, above) ? row.value : null;
};

const isJson = (listed: ListedSetting | null): boolean =>
  listed !== null && listed.setting.control.kind === "json";

const staysAsNow = (listed: ListedSetting | null, value: Json): boolean =>
  listed !== null &&
  sameJson(value === null ? heardAbove(listed) : value, listed.setting.value);

const wasOf = (
  listed: ListedSetting | null,
  row: SettingRow,
  changed: boolean,
  stays: boolean,
): HeldWas => ({
  words:
    !stays && listed !== null && drawnAsValue(listed) && !isJson(listed)
      ? row.now
      : null,
  changed,
});

function Under({
  listed,
  row,
  changed,
  stays,
}: {
  readonly listed: ListedSetting | null;
  readonly row: SettingRow;
  readonly changed: boolean;
  readonly stays: boolean;
}) {
  if (listed === null || stays) return null;
  if (standsApart(listed) || listed.setting.control.kind === "carried")
    return changed ? (
      <p className="row-inset m-0 pb-2 text-meta">
        <Was was={{ words: null, changed }} />
      </p>
    ) : null;
  if (isJson(listed))
    return (
      <Fold
        summary="Was"
        voice="meta"
        className="row-inset pb-2"
        marks={{}}
        opens={false}
      >
        <div className="pt-1">
          <JsonCode value={listed.setting.value} />
        </div>
      </Fold>
    );
  if (drawnAsValue(listed)) return null;
  return (
    <p className="row-inset m-0 -mt-1 pb-2 text-meta text-muted [overflow-wrap:anywhere]">
      <Was was={{ words: row.now, changed }} />
    </p>
  );
}

// All of the value Save writes, under a row whose own part leaves some of it out: a critical one is never saved without being seen whole.
function Whole({
  listed,
  row,
  value,
  critical,
}: {
  readonly listed: ListedSetting | null;
  readonly row: SettingRow;
  readonly value: Json;
  readonly critical: boolean;
}) {
  if (listed === null) return null;
  if (takesUnheard(listed, editOf(value)))
    return drawnAsValue(listed) ? null : (
      <WholeValue value={null} said={null} />
    );
  const saved = value ?? heardAbove(listed);
  if (!critical || rowSaysAll(listed, saved)) return null;
  const said = sameJson(value, row.value) ? (row.says?.to ?? null) : null;
  return <WholeValue value={saved} said={said} />;
}

function HeldRow({
  at,
  garden,
  row,
  value,
  onHold,
}: {
  readonly at: SettingsAt;
  readonly garden: TendyId;
  readonly row: SettingRow;
  readonly value: Json;
  readonly onHold: Hold;
}) {
  const found = useListed(at, garden, row.id);
  if (found.kind === "unlisted") return <SaidRow row={row} at={found.at} />;
  const listed = found.kind === "listed" ? found.listed : null;
  const why =
    found.kind === "listed" ? savedRow(found.at, row, value).why : null;
  const stays = staysAsNow(listed, value);
  const changed = !stays && !sameJson(value, row.value);
  const effect = row.says?.effect ?? null;
  return (
    <div
      data-held-row={row.id}
      data-changed-by-you={changed ? "" : undefined}
      className="flex min-w-0 flex-col [&_[data-setting]]:border-b-0"
    >
      <HeldSettingRow
        at={at}
        garden={garden}
        id={row.id}
        held={{
          edit: editOf(value),
          was: wasOf(listed, row, changed, stays),
          onEdit: (edit) =>
            onHold(
              row,
              valueOf(edit, row, listed === null ? null : heardAbove(listed)),
            ),
        }}
      />
      <Under listed={listed} row={row} changed={changed} stays={stays} />
      {listed === null || effect === null ? null : (
        <SaidEffect effect={effect} />
      )}
      <Whole listed={listed} row={row} value={value} critical={why !== null} />
      {why === null ? null : <CriticalWhy why={why} />}
    </div>
  );
}

export const HeldSettings: HeldDrawing = ({
  settings,
  chosen,
  onHold,
  frame,
}) => (
  <HeldRows settings={settings} frame={frame}>
    <FromLive>
      {(at) =>
        settings.rows.map((row) =>
          row.kind === "setting" ? (
            <HeldRow
              key={row.id}
              at={at}
              garden={settings.garden}
              row={row}
              value={heldOf(chosen, row)}
              onHold={onHold}
            />
          ) : (
            <HeldSecret
              key={row.id}
              row={row}
              chosen={chosen}
              kept={at.facts.secrets}
              onHold={onHold}
            />
          ),
        )
      }
    </FromLive>
  </HeldRows>
);
