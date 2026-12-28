import { useEffect, useState } from "react";

import {
  type ListedSetting,
  type RoleId,
  type RolesStarted,
} from "../../../../packages/protocol/src/index";
import {
  startPicked,
  startRemoved,
  startsOf,
  type OwnPair,
  type StartLine,
  type StartNote,
  type StartRow,
  type StartsReading,
  type StartsView,
} from "../../../../packages/view/src/starting";
import { cx, Icon } from "../kit/icons";
import { menuGroups, PressMenu, type MenuItem } from "../kit/menu";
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
import { GlyphPress } from "../kit/glyph-press";

export type ReadStarts = ReadGarden<RolesStarted>;

const CHOOSE_FOR_A_ROLE = "Choose a board for a role";

const menuLabel = (name: string): string =>
  `Choose the board ${name} starts from`;

const startedOf = (reading: GardenReading<RolesStarted>): StartsReading =>
  reading.kind === "read" ? { kind: "read", started: reading.answer } : reading;

const ownIn = (row: StartRow | undefined): number =>
  row === undefined
    ? 0
    : [row.head, ...row.lines].filter(
        (line) => line !== null && line.removes !== null,
      ).length;

type Removing = {
  readonly role: RoleId;
  readonly name: string;
  readonly before: number;
};

const focusAfter = (box: HTMLElement, removing: Removing): void => {
  const target =
    box.querySelector(`[aria-label="${menuLabel(removing.name)}"]`) ??
    box.querySelector(`[aria-label="${CHOOSE_FOR_A_ROLE}"]`);
  if (target instanceof HTMLElement) target.focus();
};

const rowIn = (view: StartsView, role: RoleId): StartRow | undefined =>
  view.kind === "read" ? view.rows.find((row) => row.role === role) : undefined;

function NoteOf({
  note,
  under,
}: {
  readonly note: StartNote | null;
  readonly under: boolean;
}) {
  if (note === null) return null;
  return (
    <p
      data-starts-note={under ? "" : undefined}
      className={cx(
        "m-0 break-words pb-1 row-inset-6 text-meta",
        note.tone === "fault" ? "text-red" : "text-muted",
      )}
    >
      {note.words}
    </p>
  );
}

function RemovePress({
  line,
  role,
  onRemove,
}: {
  readonly line: StartLine;
  readonly role: string;
  readonly onRemove: (pair: OwnPair) => void;
}) {
  const removes = line.removes;
  if (removes === null) return null;
  return (
    <GlyphPress
      mark={null}
      glyph="trash"
      words={`Remove ${line.label} from ${role}`}
      keys={null}
      look="row"
      current={false}
      disabled={false}
      onPress={() => onRemove(removes)}
    />
  );
}

function Line({
  line,
  role,
  onRemove,
}: {
  readonly line: StartLine;
  readonly role: string;
  readonly onRemove: (pair: OwnPair) => void;
}) {
  return (
    <div data-kept={line.component}>
      <div className={cx(UNDER_ROW, "flex-wrap")}>
        <span className="min-w-0 flex-1 basis-[160px] break-words">
          {line.label}
        </span>
        <span className="min-w-0 break-words text-meta text-muted">
          {line.words}
        </span>
        <RemovePress line={line} role={role} onRemove={onRemove} />
      </div>
      <NoteOf note={line.note} under={false} />
    </div>
  );
}

function Row({
  row,
  onPick,
  onRemove,
}: {
  readonly row: StartRow;
  readonly onPick: (
    role: RoleId,
    pick: StartRow["picks"][number][number],
  ) => void;
  readonly onRemove: (pair: OwnPair) => void;
}) {
  const label = menuLabel(row.name);
  const items = menuGroups(
    ...row.picks.map((group) =>
      group.map((pick): MenuItem =>
        pick.chosen
          ? {
              kind: "glyph",
              label: pick.label,
              icon: "check",
              onSelect: () => onPick(row.role, pick),
            }
          : {
              kind: "item",
              label: pick.label,
              onSelect: () => onPick(row.role, pick),
            },
      ),
    ),
  );
  return (
    <div data-starts={row.role}>
      <div data-starts-head="" className={cx(ROW, "flex-wrap")}>
        <span className="flex text-muted" aria-hidden="true">
          <Icon name="users" size={14} />
        </span>
        <span
          data-starts-name=""
          className="min-w-0 flex-1 basis-[80px] break-words font-medium"
        >
          {row.name}
        </span>
        {items.length === 0 ? null : (
          <span className="min-w-0 max-w-full [&>button]:h-auto [&>button]:min-h-6 [&>button]:max-w-full [&>button]:whitespace-normal [&>button]:break-words [&>button]:py-[2px] [&>button]:text-left">
            <PressMenu
              kind="ghost"
              label={label}
              menuLabel={label}
              word={row.word}
              glyph={<Icon name="chevron_d" size={14} />}
              width={300}
              items={items}
            />
          </span>
        )}
        {row.head === null ? null : (
          <>
            {items.length === 0 ? (
              <span data-starts-words="" className="min-w-0 break-words">
                {row.head.label}
              </span>
            ) : null}
            <span className="ml-auto flex min-w-0 flex-wrap items-center gap-3">
              <span
                data-starts-words=""
                className="min-w-0 break-words text-meta text-muted"
              >
                {row.head.words}
              </span>
              <RemovePress
                line={row.head}
                role={row.name}
                onRemove={onRemove}
              />
            </span>
          </>
        )}
      </div>
      {row.head === null ? null : <NoteOf note={row.head.note} under />}
      {row.gone === null ? null : (
        <p className="m-0 break-words pb-1 row-inset-6 text-meta text-red">
          {row.gone}
        </p>
      )}
      {row.said === null ? null : (
        <p
          data-starts-said=""
          className="m-0 break-words pb-1 row-inset-6 text-meta text-muted"
        >
          {row.said}
        </p>
      )}
      {row.lines.map((line, index) => (
        <Line
          key={`${line.at} ${index}`}
          line={line}
          role={row.name}
          onRemove={onRemove}
        />
      ))}
    </div>
  );
}

export function StartRows({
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
  const reading = startedOf(
    useGardenReading(
      at.garden.readStarts,
      garden,
      readingKey(setting.value, at.facts.roles),
    ),
  );
  const view = startsOf(reading, garden, at.nameOf, adding);
  const { box, mark } = usePendingFocus<Removing>(
    note,
    (removing) =>
      view.kind === "read" &&
      ownIn(rowIn(view, removing.role)) < removing.before,
    focusAfter,
  );
  const own = shownItems(listed, state.edits.get(setting.id), at.here)
    .filter((item) => isHere(item.from, at.here))
    .map((item) => item.value);
  const addedRow = adding === null ? undefined : rowIn(view, adding);
  const addedShown =
    addedRow !== undefined &&
    (addedRow.head !== null || addedRow.lines.length > 0);
  useEffect(() => {
    if (addedShown) setAdding(null);
  }, [addedShown]);
  const pick = (
    role: RoleId,
    chosen: StartRow["picks"][number][number],
  ): void => {
    const row = rowIn(view, role);
    state.write(setting, {
      kind: "value",
      value: [
        ...startPicked(own, role, chosen.component, row?.replaces ?? null),
      ],
    });
  };
  const remove = (pair: OwnPair): void => {
    mark({
      role: pair.role,
      name: rowIn(view, pair.role)?.name ?? pair.role,
      before: ownIn(rowIn(view, pair.role)),
    });
    state.write(setting, {
      kind: "value",
      value: [...startRemoved(own, pair)],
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
    <div
      ref={box}
      data-setting={setting.id}
      data-starting-read={view.kind === "read" ? "" : undefined}
    >
      <div className={cx(ROW, "flex-wrap")}>
        <span className="min-w-0 flex-1 basis-[180px] break-words font-semibold">
          {setting.label}
        </span>
        {roleItems.length === 0 ? null : (
          <PressMenu
            kind="quiet"
            label={CHOOSE_FOR_A_ROLE}
            menuLabel={CHOOSE_FOR_A_ROLE}
            word={CHOOSE_FOR_A_ROLE}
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
            <Row key={row.role} row={row} onPick={pick} onRemove={remove} />
          ))
        : null}
      <Note notice={note} />
    </div>
  );
}
