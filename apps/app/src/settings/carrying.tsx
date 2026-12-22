import { useEffect, useState } from "react";

import {
  type ListedSetting,
  type Json,
  isRecord,
  type RoleId,
  type RolesCarried,
} from "../../../../packages/protocol/src/index";
import {
  carryAdded,
  carryOf,
  proposedCarry,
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
import { useRemoves } from "../kit/removes";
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
  const removing = useRemoves();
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
            onClick={removing(() => onRemove(removes))}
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

const assignment = (item: Json): item is { role: string; toolkit: string } =>
  isRecord(item) &&
  typeof item.role === "string" &&
  typeof item.toolkit === "string";
const includesPair = (
  items: readonly Json[],
  pair: { role: string; toolkit: string },
) =>
  items.some(
    (one) =>
      assignment(one) && one.role === pair.role && one.toolkit === pair.toolkit,
  );
type ScopeProps = {
  readonly before: readonly Json[];
  readonly own: readonly Json[];
  readonly info: RolesCarried;
  readonly everywhere: boolean;
  readonly change: (items: Json[]) => void;
};

export function CarrySummary({
  before,
  own,
  info,
  everywhere,
  change,
}: ScopeProps) {
  const added = own
    .filter(assignment)
    .filter((pair) => !includesPair(before, pair));
  const removed = before
    .filter(assignment)
    .filter((pair) => !includesPair(own, pair));
  const name = (kit: string) =>
    info.carriable.find((one) => one.id === kit)?.name ?? kit;
  const scope = (id: string) =>
    id === "*"
      ? "Every role"
      : id === "builder"
        ? "All Builders"
        : (info.roles.find((one) => one.id === id)?.name ?? id);
  const place = everywhere ? "all gardens" : "this garden and its subgardens";
  return (
    <div className="flex flex-col gap-2 py-2">
      {added.length + removed.length === 0 ? (
        <p className="m-0 text-meta text-muted">
          No change to toolkit assignments.
        </p>
      ) : null}
      {added.map((pair) => (
        <div
          key={pair.role + " " + pair.toolkit}
          className="flex min-w-0 flex-col gap-2"
        >
          <div className="font-semibold text-ink [overflow-wrap:anywhere]">
            Add {name(pair.toolkit)} to{" "}
            {pair.role === "*"
              ? "every role"
              : pair.role === "builder"
                ? "all Builders"
                : scope(pair.role)}{" "}
            in {place}?
          </div>
          <div className="flex flex-wrap gap-2">
            <PressMenu
              kind="quiet"
              label={"Choose roles for " + name(pair.toolkit)}
              menuLabel="Apply to"
              word={scope(pair.role)}
              glyph={<Icon name="chevron_d" size={14} />}
              width={220}
              items={[...info.roles.map((one) => one.id), "*"]
                .filter(
                  (id) =>
                    !own.some(
                      (other) =>
                        other !== pair &&
                        assignment(other) &&
                        other.toolkit === pair.toolkit &&
                        other.role === id,
                    ),
                )
                .map((id) => ({
                  kind: "item",
                  label: scope(id),
                  onSelect: () =>
                    change(
                      own.map((other) =>
                        other === pair ? { ...pair, role: id } : other,
                      ),
                    ),
                }))}
            />
          </div>
          <p className="m-0 text-meta text-muted">
            {pair.role === "*"
              ? "Includes current and future roles, including helpers."
              : "Applies to running and newly started agents with this role."}
          </p>
        </div>
      ))}
      {removed.map((pair) => (
        <p
          key={pair.role + " " + pair.toolkit}
          className="m-0 font-semibold text-ink"
        >
          Remove {name(pair.toolkit)} from {scope(pair.role)} in {place}?
        </p>
      ))}
    </div>
  );
}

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
  const [expanded, setExpanded] = useState(false);
  const [adding, setAdding] = useState<RoleId | null>(null);
  const note = state.notes.get(setting.id) ?? null;
  const reading = carriedOf(
    useGardenReading(
      at.garden.readCarried,
      garden,
      readingKey(setting.value, at.facts.roles),
    ),
  );
  const items = shownItems(listed, state.edits.get(setting.id), at.here);
  const own = items
    .filter((item) => isHere(item.from, at.here))
    .map((item) => item.value);
  const before = shownItems(listed, undefined, at.here)
    .filter((item) => isHere(item.from, at.here))
    .map((item) => item.value);
  const all = items.flatMap((item) =>
    assignment(item.value) && item.value.role === "*"
      ? [{ toolkit: item.value.toolkit, from: item.from }]
      : [],
  );
  const held = at.drawn.kind === "held";
  const assignments =
    reading.kind === "read" && all.length
      ? {
          ...reading,
          carried: {
            ...reading.carried,
            carried: reading.carried.carried.filter(
              (one) =>
                one.from.kind === "role" ||
                !all.some((entry) => entry.toolkit === one.toolkit),
            ),
            carriable: reading.carried.carriable.filter(
              (kit) => !all.some((entry) => entry.toolkit === kit.id),
            ),
          },
        }
      : reading;
  const preview = held ? proposedCarry(assignments, garden, own) : assignments;
  const view = carryOf(preview, garden, at.nameOf, adding);
  const { box, mark } = usePendingFocus<Pending>(
    note,
    (pending) =>
      view.kind === "read" &&
      holds(view, pending.pair) === (pending.kind === "added"),
    focusAfter,
  );
  useEffect(() => {
    if (
      adding !== null &&
      view.kind === "read" &&
      view.rows.some((row) => row.role === adding && row.lines.length > 0)
    )
      setAdding(null);
  }, [adding, view]);
  const removing = useRemoves();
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
      {held && reading.kind === "read" ? (
        <>
          <CarrySummary
            before={before}
            own={own}
            info={reading.carried}
            everywhere={at.marks === "home"}
            change={(value) => state.write(setting, { kind: "value", value })}
          />
          <button
            type="button"
            className={pressClass("ghost")}
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? "Hide assignments" : "Edit assignments"}
          </button>
        </>
      ) : null}
      {!held || expanded || reading.kind !== "read" ? (
        <>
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
          {reading.kind === "read" ? (
            <>
              {all.map(({ toolkit, from }, i) => (
                <div key={i} className={cx(UNDER_ROW, "flex-wrap")}>
                  <span className="min-w-0 flex-1 font-semibold">
                    {reading.carried.carriable.find((k) => k.id === toolkit)
                      ?.name ?? toolkit}{" "}
                    · Every role
                  </span>
                  {isHere(from, at.here) ? (
                    <button
                      type="button"
                      className={pressClass("ghost")}
                      aria-label={"Remove " + toolkit + " from every role"}
                      onClick={removing(
                        () =>
                          void state.write(setting, {
                            kind: "value",
                            value: own.filter(
                              (one) =>
                                !assignment(one) ||
                                one.role !== "*" ||
                                one.toolkit !== toolkit,
                            ),
                          }),
                      )}
                    >
                      Remove
                    </button>
                  ) : (
                    <span className="text-meta text-muted">Inherited</span>
                  )}
                </div>
              ))}
              {reading.carried.carriable.some(
                (one) => !all.some((entry) => entry.toolkit === one.id),
              ) ? (
                <div className={cx(UNDER_ROW, "flex-wrap")}>
                  <PressMenu
                    kind="quiet"
                    label="Add a toolkit to every role"
                    menuLabel="Every role"
                    word="Add a toolkit to every role"
                    glyph={<Icon name="plus" size={14} />}
                    width={240}
                    items={reading.carried.carriable
                      .filter(
                        (kit) => !all.some((entry) => entry.toolkit === kit.id),
                      )
                      .map((kit) => ({
                        kind: "item",
                        label: kit.name,
                        onSelect: () =>
                          state.write(setting, {
                            kind: "value",
                            value: [...own, { role: "*", toolkit: kit.id }],
                          }),
                      }))}
                  />
                </div>
              ) : null}
            </>
          ) : null}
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
        </>
      ) : null}
      <Note notice={state.notes.get(setting.id) ?? null} />
    </div>
  );
}
