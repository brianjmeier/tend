import {
  sameJson,
  unseenEscaped,
  type GardenProposal,
  type Json,
  type ListedSetting,
  type ProposedRow,
  type TendyId,
} from "../../../../../../packages/protocol/src/index";
import type { HeldFrame, Hold } from "../../../asks/answering";
import {
  heldOf,
  isLeftOut,
  type Chosen,
} from "../../../../../../packages/view/src/asks";
import { GlyphPress } from "../../../kit/glyph-press";
import { Fold } from "../../../kit/fold";
import { JsonCode } from "../../../settings/json-code";
import { Was } from "../../../settings/declared";
import { criticalWords } from "../../../../../../packages/view/src/setting-words";
import type { Edit } from "../../../settings/edits";
import { UNREAD_SETTING } from "../../../settings/readers";
import { RowLabel } from "../../../settings/row-label";
import type { HeldWas } from "../../../settings/row-at";
import { ROW_LINE } from "../../../settings/row";
import { cx } from "../../../kit/icons";
import { drawnAsValue, standsApart } from "./by-kind";
import {
  FromLive,
  HeldSettingRow,
  useListed,
  type SettingsAt,
} from "./settingrow";

type SettingRow = Extract<ProposedRow, { readonly kind: "setting" }>;

type SecretRow = Extract<ProposedRow, { readonly kind: "secret" }>;

const lowered = (words: string): string =>
  `${words.charAt(0).toLowerCase()}${words.slice(1)}`;

export const typedSecretWords = (kept: string): string =>
  `Typed by you just now · ${lowered(kept)} when you Save`;

export const SECRET_LEFT_OUT = "Left out: nothing is kept";

const capitalised = (words: string): string =>
  `${words.charAt(0).toUpperCase()}${words.slice(1)}`;

const sentenceOf = (why: string): string =>
  `${capitalised(why)}${why.endsWith(".") ? "" : "."}`;

export const notKeptWords = (why: string): string =>
  `Not kept last time. ${sentenceOf(why)}`;

const HIDDEN = "••••••••";

const ABOVE_HOLDS = "What the garden above holds";

const SAID_VALUE =
  "row-inset m-0 pb-2 whitespace-pre-wrap text-ui text-ink [overflow-wrap:anywhere]";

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
  sameJson(value === null ? listed.aboveValue : value, listed.setting.value);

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

function CriticalWhy({ why }: { readonly why: string }) {
  return (
    <p
      data-critical-why=""
      className="row-inset m-0 -mt-1 pb-2 text-meta text-muted [overflow-wrap:anywhere]"
    >
      {sentenceOf(why)}
    </p>
  );
}

function SaidValue({ row }: { readonly row: SettingRow }) {
  const to = row.says?.to ?? null;
  if (to === null && row.value === null)
    return <p className={SAID_VALUE}>{ABOVE_HOLDS}</p>;
  if (to === null && typeof row.value !== "string")
    return (
      <div className="row-inset pb-2">
        <JsonCode value={row.value} />
      </div>
    );
  return (
    <p data-held-value="" className={SAID_VALUE}>
      {to ?? unseenEscaped(String(row.value))}
    </p>
  );
}

// A row this page cannot list, drawn from what the daemon says of it, with nothing on it to change.
function SaidRow({ row }: { readonly row: SettingRow }) {
  const { says } = row;
  const why =
    says === null
      ? UNREAD_SETTING
      : says.critical === null
        ? null
        : criticalWords(says.critical);
  return (
    <div data-held-row={row.id} className="flex min-w-0 flex-col">
      <div className={cx(ROW_LINE, "row-inset pb-1")}>
        <RowLabel
          label={says?.label ?? row.id}
          sub={<Was was={{ words: row.now, changed: false }} />}
        />
      </div>
      <SaidValue row={row} />
      {why === null ? null : <CriticalWhy why={why} />}
    </div>
  );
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
  if (found.kind === "unlisted") return <SaidRow row={row} />;
  const listed = found.kind === "listed" ? found.listed : null;
  const stays = staysAsNow(listed, value);
  const changed = !stays && !sameJson(value, row.value);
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
              valueOf(edit, row, listed === null ? null : listed.aboveValue),
            ),
        }}
      />
      <Under listed={listed} row={row} changed={changed} stays={stays} />
      {listed === null || listed.critical === null ? null : (
        <CriticalWhy why={criticalWords(listed.critical)} />
      )}
    </div>
  );
}

function HeldSecret({
  row,
  left,
  kept,
  onHold,
}: {
  readonly row: SecretRow;
  readonly left: boolean;
  readonly kept: string;
  readonly onHold: Hold;
}) {
  return (
    <div
      data-held-row={row.id}
      data-left-out={left ? "" : undefined}
      className="row-inset flex min-w-0 flex-col"
    >
      <div className={cx(ROW_LINE, "flex-wrap")}>
        <RowLabel
          label={row.label}
          sub={left ? SECRET_LEFT_OUT : typedSecretWords(kept)}
        />
        <span className="flex flex-none items-center gap-2">
          {left ? null : <span className="text-meta text-muted">{HIDDEN}</span>}
          <GlyphPress
            glyph={left ? "undo" : "x"}
            words={left ? `Keep ${row.label}` : `Leave out ${row.label}`}
            keys={null}
            look="row"
            current={false}
            disabled={false}
            onPress={() => onHold(row, left ? true : null)}
          />
        </span>
      </div>
      {left || row.why === null ? null : (
        <p className="m-0 -mt-1 pb-2 text-meta text-muted [overflow-wrap:anywhere]">
          {notKeptWords(row.why)}
        </p>
      )}
    </div>
  );
}

const FRAME: Readonly<Record<HeldFrame, string>> = {
  edge: "",
  boxed: "rounded-press border border-line bg-card px-3.5",
};

export function HeldSettings({
  settings,
  chosen,
  onHold,
  frame,
}: {
  readonly settings: GardenProposal;
  readonly chosen: Chosen;
  readonly onHold: Hold;
  readonly frame: HeldFrame;
}) {
  return (
    <div
      data-held-settings={settings.garden}
      className={cx(
        "flex min-w-0 flex-col divide-y divide-line py-1 [&_[data-row-label]]:min-w-[120px]",
        FRAME[frame],
      )}
    >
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
                left={isLeftOut(chosen, row)}
                kept={at.facts.secrets}
                onHold={onHold}
              />
            ),
          )
        }
      </FromLive>
    </div>
  );
}
