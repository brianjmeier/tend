import { Fragment, useRef, useState, type ReactNode } from "react";

import {
  dropKept,
  keptOpened,
  useKept,
  useKeptAt,
  type KeptAt,
  type OpenedEntry,
} from "./kept-entry";
import type { Place } from "../shell/tabs";

import {
  isRecord,
  sameJson,
  valueAt,
  type From,
  type ItemField,
  type Json,
  type ListControl,
  type ListedSetting,
  type ListItem,
} from "../../../../packages/protocol/src/index";
import { fieldsSayAll } from "../../../../packages/view/src/setting-words";
import { cx } from "../kit/icons";
import { FOCUS_RING, Press } from "../kit/primitives";
import type { Notice } from "../kit/refusal";
import type { RowAt } from "./row-at";
import type { DeclaredState } from "./use-declared";
import { isHere, shownItems } from "./edits";
import { textOf } from "./machine-picks";
import { Opener, useFocusBack } from "./focus-back";
import {
  ItemEntry,
  NO_EXTRA,
  NOTHING_FIXED,
  type ItemOffers,
} from "./item-entry";
import { CardDivider } from "./group";
import { Note } from "./note";
import { RecordLine, RecordOpen, Records } from "../kit/records";
import type { Mark } from "../kit/source-mark";
import { GlyphPress } from "../kit/glyph-press";

const titledIn = (item: Json, field: string): string | null => {
  const titled = isRecord(item) ? item[field] : undefined;
  return typeof titled === "string" && titled.trim() !== "" ? titled : null;
};

/** What an item that does not read is called: by its title when that much of it reads. */
const unreadTitleOf = (item: Json, field: string): string =>
  titledIn(item, field) ?? "Unnamed";

export const titleOf = (item: Json, field: string): string =>
  titledIn(item, field) ?? JSON.stringify(item);

const DAY = { day: "numeric", month: "short", year: "numeric" } as const;

const TIME = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" } as const;

const momentWords = (
  value: Json | undefined,
  timeZone: string,
): readonly string[] => {
  const at = typeof value === "string" ? Date.parse(value) : Number.NaN;
  return Number.isNaN(at)
    ? []
    : [
        `${new Intl.DateTimeFormat("en-GB", { ...DAY, timeZone }).format(at)}, ${new Intl.DateTimeFormat("en-GB", { ...TIME, timeZone }).format(at)}`,
      ];
};

const shownWords = (
  item: Json,
  shows: readonly (readonly string[])[],
  fields: readonly ItemField[],
  timeZone: string,
): readonly string[] =>
  shows.flatMap((path) => {
    const field = fields.find((one) => one.path.join(".") === path.join("."));
    const control = field?.control;
    const value = valueAt(item, path);
    if (control?.kind === "moment") return momentWords(value, timeZone);
    if (field?.control.kind === "text")
      return typeof value === "string" && value !== ""
        ? [`${field.label} ${value}`]
        : [];
    const option =
      control?.kind === "select"
        ? control.options.find((one) => one.value === value)
        : undefined;
    return option === undefined ? [] : [option.words];
  });

const sayable = ({ control }: ItemField): boolean =>
  control.kind === "moment" ||
  control.kind === "text" ||
  control.kind === "select";

// Whether the rows of a list, each its item's title and the fields under it, say every part of what it holds.
export const rowsSayAll = (control: ListControl, value: Json): boolean =>
  fieldsSayAll(control, value) &&
  control.fields.every((field) => {
    const path = field.path.join(".");
    return (
      path === control.titledBy ||
      (sayable(field) && control.shows.some((one) => one.join(".") === path))
    );
  });

function Shown({ words }: { readonly words: readonly string[] }) {
  if (words.length === 0) return null;
  return <span className="text-meta text-muted">{words.join(" · ")}</span>;
}

// An open item is known by what it held when it was opened, since a change made elsewhere can move it.
type Opened = OpenedEntry<Json>;

const isItem = (at: unknown): at is Json => isRecord(at);

const CLOSED: Opened = { kind: "closed" };

const NOTHING_LISTED = "Nothing is listed yet.";

const MOVED_WHILE_OPEN: Notice = {
  words:
    "This changed or was removed elsewhere while it was open, so nothing was changed.",
  tone: "error",
};

export type ListItems = {
  /** Whether the person adds and edits items here, or only takes them out. */
  readonly grows: boolean;
  /** What to say of an item that does not read, or null for one that does. */
  readonly unread: (item: Json) => string | null;
  readonly actions: ReactNode;
  readonly label: string;
  readonly titledBy: string;
  readonly shows: readonly (readonly string[])[];
  readonly starts: Json;
  readonly fields: readonly ItemField[];
  /** The fields as the row of an item says them, by where the item comes from. */
  readonly fieldsOf: (from: From) => readonly ItemField[];
  readonly offers: ItemOffers;
  readonly items: readonly ListItem[];
  readonly isOwn: (from: From) => boolean;
  readonly words: (from: From) => Mark | null;
  readonly write: (own: readonly Json[]) => void;
  readonly save: (own: readonly Json[]) => Promise<Notice | null>;
  readonly kept: KeptAt;
};

export function ListRows({
  grows,
  unread,
  actions,
  label,
  titledBy,
  shows,
  starts,
  fields,
  fieldsOf,
  offers,
  items,
  isOwn,
  words,
  write,
  save,
  kept,
}: ListItems) {
  const openedKept = useKept<Opened>(
    kept("opened"),
    CLOSED,
    keptOpened(isItem),
  );
  const opened = openedKept.value;
  const setOpened = openedKept.set;
  const entryKept = (one: Opened): Place =>
    kept(one.kind === "editing" ? `item.${JSON.stringify(one.at)}` : "new");
  const { root, backTo } = useFocusBack();
  const own = items
    .filter((item) => isOwn(item.from))
    .map((item) => item.value);
  const editing = opened.kind === "editing" ? opened.at : null;
  // While it saves, the open item's row already holds what was sent.
  const [sent, setSent] = useState<Json | null>(null);
  const [refused, setRefused] = useState<Notice | null>(null);
  const openedNow = useRef(opened);
  openedNow.current = opened;
  const rowOf = (value: Json | null): number =>
    editing === null || value === null
      ? -1
      : items.findIndex(
          (item) => isOwn(item.from) && sameJson(item.value, value),
        );
  const heldAt = rowOf(editing);
  const openAt = heldAt < 0 ? rowOf(sent) : heldAt;
  const close = (): void => {
    backTo(openAt < 0 ? "add" : `item:${openAt}`);
    dropKept(entryKept(opened));
    openedKept.drop(CLOSED);
    setRefused(null);
  };
  const saved = async (next: readonly Json[]): Promise<Notice | null> => {
    const told = await save(next);
    if (told === null && openedNow.current === opened) close();
    return told;
  };
  const saveEdited = async (value: Json): Promise<Notice | null> => {
    const at = own.findIndex((one) => sameJson(one, editing));
    if (at < 0) return MOVED_WHILE_OPEN;
    setSent(value);
    setRefused(null);
    try {
      const told = await saved(
        own.map((one, index) => (index === at ? value : one)),
      );
      setRefused(told);
      return told;
    } finally {
      setSent(null);
    }
  };
  const edited = (item: Json): ReactNode => (
    <ItemEntry
      label={titleOf(item, titledBy)}
      fields={fields}
      fixed={NOTHING_FIXED}
      start={item}
      extra={NO_EXTRA}
      offers={offers}
      onSave={saveEdited}
      onCancel={close}
      kept={entryKept(opened)}
    />
  );
  return (
    <div ref={root} className="contents">
      <Records
        name={label}
        mark={null}
        head={
          <div className="flex min-w-0 flex-wrap items-center gap-2 empty:hidden">
            {opened.kind === "adding" || !grows ? null : (
              <Opener name="add">
                <Press
                  kind="quiet"
                  icon="plus"
                  onClick={() => setOpened({ kind: "adding" })}
                >
                  Add
                </Press>
              </Opener>
            )}
            {actions}
          </div>
        }
        rows={items.map((item, at) => {
          const torn = unread(item.value);
          const title =
            torn === null
              ? titleOf(item.value, titledBy)
              : unreadTitleOf(item.value, titledBy);
          return at === openAt ? (
            <RecordOpen key={`open:${JSON.stringify(editing)}`} marks={{}}>
              {edited(item.value)}
            </RecordOpen>
          ) : (
            <RecordLine
              busy={false}
              key={at}
              marks={{}}
              title={
                grows && torn === null && isOwn(item.from) ? (
                  <Opener name={`item:${at}`}>
                    <button
                      type="button"
                      className={cx(
                        "min-w-0 cursor-pointer break-words border-0 bg-transparent p-0 text-left text-row-title font-semibold text-ink touch:min-h-11",
                        FOCUS_RING,
                      )}
                      onClick={() =>
                        setOpened({ kind: "editing", at: item.value })
                      }
                    >
                      {title}
                    </button>
                  </Opener>
                ) : (
                  title
                )
              }
              from={words(item.from)}
              facts={null}
              ends={
                isOwn(item.from) ? (
                  <GlyphPress
                    mark={null}
                    glyph="trash"
                    words={`Remove ${title}`}
                    keys={null}
                    look="row"
                    current={false}
                    disabled={false}
                    onPress={() =>
                      write(own.filter((_, index) => index !== at))
                    }
                  />
                ) : null
              }
              under={
                <Shown
                  words={
                    torn === null
                      ? shownWords(
                          item.value,
                          shows,
                          fieldsOf(item.from),
                          offers.timeZone,
                        )
                      : [torn]
                  }
                />
              }
            />
          );
        })}
        empty={NOTHING_LISTED}
      />
      {editing !== null && openAt < 0 ? (
        <>
          {edited(editing)}
          <Note notice={refused} />
        </>
      ) : null}
      {opened.kind === "adding" ? (
        <ItemEntry
          label={`New item for ${label}`}
          fields={fields}
          fixed={NOTHING_FIXED}
          start={starts}
          extra={NO_EXTRA}
          offers={offers}
          onSave={(value) => saved([...own, value])}
          onCancel={close}
          kept={kept("new")}
        />
      ) : null}
    </div>
  );
}

export type SaveOwn = (own: readonly Json[]) => Promise<Notice | null>;

export type AddableRow = {
  readonly item: ListItem;
  readonly at: number | null;
  readonly own: readonly Json[];
  readonly save: SaveOwn;
  readonly remove: (own: readonly Json[]) => void;
};

export type Adding = {
  readonly starts: Json;
  readonly onSave: (entry: Json) => Promise<Notice | null>;
  readonly onCancel: () => void;
  readonly kept: KeptAt;
};

const isOpen = (kept: unknown): boolean | null =>
  typeof kept === "boolean" ? kept : null;

export function AddableRows({
  listed,
  list,
  state,
  at,
  addLabel,
  emptyWords,
  groupOf,
  row,
  adding,
}: {
  readonly listed: ListedSetting;
  readonly list: ListControl;
  readonly state: DeclaredState;
  readonly at: RowAt;
  readonly addLabel: string;
  readonly emptyWords: string;
  readonly groupOf: (item: ListItem) => string;
  readonly row: (shown: AddableRow) => ReactNode;
  readonly adding: (entry: Adding) => ReactNode;
}) {
  const { setting } = listed;
  const kept = useKeptAt(at, setting.id);
  const openKept = useKept(kept("adding"), false, isOpen);
  const open = openKept.value;
  const { root, backTo } = useFocusBack();
  const close = (): void => {
    backTo("add");
    dropKept(kept("new"));
    dropKept(kept("byPath"));
    openKept.drop(false);
  };
  const items = shownItems(listed, state.edits.get(setting.id), at.here);
  const own = items
    .filter((item) => isHere(item.from, at.here))
    .map((item) => item.value);
  const groups = [...new Set(items.map(groupOf))];
  const save: SaveOwn = (next) => state.save(setting, next);
  const added = async (entry: Json): Promise<Notice | null> => {
    const told = await save([...own, entry]);
    if (told === null) close();
    return told;
  };
  return (
    <div ref={root} data-setting={setting.id}>
      <Records
        name={setting.label}
        mark={null}
        head={
          open ? null : (
            <Opener name="add">
              <Press
                kind="quiet"
                icon="plus"
                onClick={() => openKept.set(true)}
              >
                {addLabel}
              </Press>
            </Opener>
          )
        }
        rows={groups.flatMap((group) => [
          ...(groups.length > 1
            ? [
                <li key={`group-${group}`} data-group="">
                  <CardDivider name={group} />
                </li>,
              ]
            : []),
          ...items.flatMap((item, index) =>
            groupOf(item) === group
              ? [
                  <Fragment key={`${index}-${textOf(item.value, "name")}`}>
                    {row({
                      item,
                      at: isHere(item.from, at.here) ? index : null,
                      own,
                      save,
                      // Said under the list: a removed row is gone while it saves.
                      remove: (own) =>
                        void state.write(setting, {
                          kind: "value",
                          value: [...own],
                        }),
                    })}
                  </Fragment>,
                ]
              : [],
          ),
        ])}
        empty={emptyWords}
      />
      {open
        ? adding({
            starts: list.starts,
            onSave: added,
            onCancel: close,
            kept,
          })
        : null}
      <Note notice={state.notes.get(setting.id) ?? null} />
    </div>
  );
}
