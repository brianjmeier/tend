import { useEffect, useState } from "react";

import {
  type ListedSetting,
  type RoleId,
  type RolesCarried,
} from "../../../../packages/protocol/src/index";
import {
  carryAdded,
  carryOf,
  carryRemoved,
  type CarriedReading,
  type CarryAdds,
  type CarryLine,
  type CarryRow,
  type CarryView,
  type Pair,
} from "../../../../packages/view/src/carrying";
import { cx, Icon } from "../kit/icons";
import { PressMenu, type MenuItem } from "../kit/menu";
import { pressClass } from "../kit/primitives";
import type { GardenRowAt } from "./row-at";
import { isHere, shownItems } from "./edits";
import {
  readingKey,
  useGardenReading,
  usePendingFocus,
  type GardenReading,
  type ReadGarden,
} from "./garden-reading";
import { Note } from "./note";
import { ROW, UNDER_ROW } from "./row";
import type { DeclaredState } from "./use-declared";

export type ReadCarried = ReadGarden<RolesCarried>;

const carriedOf = (reading: GardenReading<RolesCarried>): CarriedReading =>
  reading.kind === "read" ? { kind: "read", carried: reading.answer } : reading;

const addItems = (
  adds: CarryAdds,
  onAdd: (toolkit: CarryLine["toolkit"]) => void,
): readonly MenuItem[] => {
  if (adds.kind === "offers")
    return adds.offers.map((offer): MenuItem => ({
      kind: "item",
      label: offer.label,
      onSelect: () => onAdd(offer.toolkit),
    }));
  return adds.kind === "none" ? [{ kind: "note", label: adds.words }] : [];
};

function Line({
  line,
  role,
  onRemove,
}: {
  readonly line: CarryLine;
  readonly role: string;
  readonly onRemove: (pair: Pair) => void;
}) {
  const removes = line.removes;
  return (
    <div data-carried={line.toolkit}>
      <div className={cx(UNDER_ROW, "flex-wrap")}>
        <span className="min-w-[180px] flex-1 break-words font-semibold">
          {line.name}
        </span>
        <span className="break-words text-meta text-muted">{line.words}</span>
        {removes === null ? null : (
          <button
            type="button"
            aria-label={`Remove ${line.name} from ${role}`}
            className={pressClass("ghost")}
            onClick={() => onRemove(removes)}
          >
            <Icon name="x" size={14} />
            Remove
          </button>
        )}
      </div>
      {line.fault === null ? null : (
        <p className="m-0 break-words pb-1 row-inset-6 text-meta text-red">
          {line.fault}
        </p>
      )}
    </div>
  );
}

function Row({
  row,
  onAdd,
  onRemove,
}: {
  readonly row: CarryRow;
  readonly onAdd: (pair: Pair) => void;
  readonly onRemove: (pair: Pair) => void;
}) {
  const items = addItems(row.adds, (toolkit) =>
    onAdd({ role: row.role, toolkit }),
  );
  return (
    <div data-carries={row.role}>
      <div className={cx(ROW, "flex-wrap")}>
        <span className="flex text-muted" aria-hidden="true">
          <Icon name="users" size={14} />
        </span>
        <span className="min-w-0 flex-1 break-words font-medium">
          {row.name}
        </span>
        {items.length === 0 ? null : (
          <PressMenu
            kind="quiet"
            label={`Add a toolkit to ${row.name}`}
            menuLabel={`Add a toolkit to ${row.name}`}
            word="Add a toolkit"
            glyph={<Icon name="plus" size={14} />}
            width={280}
            items={items}
          />
        )}
      </div>
      {row.gone === null ? null : (
        <p className="m-0 break-words pb-1 row-inset-6 text-meta text-red">
          {row.gone}
        </p>
      )}
      {row.lines.map((line) => (
        <Line
          key={`${line.words} ${line.toolkit}`}
          line={line}
          role={row.name}
          onRemove={onRemove}
        />
      ))}
    </div>
  );
}

type Pending = { readonly kind: "added" | "removed"; readonly pair: Pair };

const ADD_TO_A_ROLE = "Add a toolkit to a role";

const holds = (view: CarryView, pair: Pair): boolean =>
  view.kind === "read" &&
  view.rows.some(
    (row) =>
      row.role === pair.role &&
      row.lines.some(
        (line) => line.toolkit === pair.toolkit && line.removes !== null,
      ),
  );

const focusAfter = (box: HTMLElement, pending: Pending): void => {
  const row = box.querySelector(`[data-carries="${pending.pair.role}"]`);
  const target =
    pending.kind === "added"
      ? row?.querySelector(`[data-carried="${pending.pair.toolkit}"] button`)
      : (row?.querySelector(":scope > div:first-child button") ??
        box.querySelector(`[aria-label="${ADD_TO_A_ROLE}"]`));
  if (target instanceof HTMLElement) target.focus();
};

export function CarryRows({
  listed,
  state,
  at,
}: {
  readonly listed: ListedSetting;
  readonly state: DeclaredState;
  readonly at: GardenRowAt;
}) {
  const garden = at.here.at;
  const { setting } = listed;
  const [adding, setAdding] = useState<RoleId | null>(null);
  const note = state.notes.get(setting.id) ?? null;
  const reading = carriedOf(
    useGardenReading(
      at.garden.readCarried,
      garden,
      readingKey(setting.value, at.facts.roles),
    ),
  );
  const view = carryOf(reading, garden, at.nameOf, adding);
  const { box, mark } = usePendingFocus<Pending>(
    note,
    (pending) =>
      view.kind === "read" &&
      holds(view, pending.pair) === (pending.kind === "added"),
    focusAfter,
  );
  const own = shownItems(listed, state.edits.get(setting.id), at.here)
    .filter((item) => isHere(item.from, at.here))
    .map((item) => item.value);
  useEffect(() => {
    if (
      adding !== null &&
      view.kind === "read" &&
      view.rows.some((row) => row.role === adding && row.lines.length > 0)
    )
      setAdding(null);
  }, [adding, view]);
  const add = (pair: Pair): void => {
    mark({ kind: "added", pair });
    state.write(setting, { kind: "value", value: [...carryAdded(own, pair)] });
  };
  const remove = (pair: Pair): void => {
    mark({ kind: "removed", pair });
    state.write(setting, {
      kind: "value",
      value: [...carryRemoved(own, pair)],
    });
  };
  const roleItems: readonly MenuItem[] =
    view.kind === "read"
      ? view.roles.map((one): MenuItem => ({
          kind: "item",
          label: one.label,
          onSelect: () => setAdding(one.role),
        }))
      : [];
  return (
    <div ref={box} data-setting={setting.id} data-carrying="">
      <div className={cx(ROW, "flex-wrap")}>
        <span className="min-w-[180px] flex-1 break-words font-semibold">
          {setting.label}
        </span>
        {roleItems.length === 0 ? null : (
          <PressMenu
            kind="quiet"
            label={ADD_TO_A_ROLE}
            menuLabel={ADD_TO_A_ROLE}
            word={ADD_TO_A_ROLE}
            glyph={<Icon name="plus" size={14} />}
            width={240}
            items={roleItems}
          />
        )}
      </div>
      {view.kind === "reading" ? (
        <p className="m-0 py-2 text-meta text-muted">{view.words}</p>
      ) : null}
      {view.kind === "refused" ? (
        <p role="alert" className="m-0 break-words py-2 text-meta text-red">
          {view.words}
        </p>
      ) : null}
      {view.kind === "read" && view.none !== null ? (
        <p className="m-0 py-2 text-meta text-muted">{view.none}</p>
      ) : null}
      {view.kind === "read"
        ? view.rows.map((row) => (
            <Row key={row.role} row={row} onAdd={add} onRemove={remove} />
          ))
        : null}
      <Note notice={state.notes.get(setting.id) ?? null} />
    </div>
  );
}
