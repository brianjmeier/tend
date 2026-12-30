import {
  useContext,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";

import {
  isRecord,
  type ItemField,
  type Json,
  type ListControl,
  type ListedSetting,
  type ListItem,
} from "../../../../packages/protocol/src/index";
import { ageOf } from "../../../../packages/view/src/age";
import { kindCalledOf } from "../../../../packages/view/src/item-fields";
import {
  programOffersOf,
  type ProgramOffer,
  type ProgramsRead,
} from "../../../../packages/view/src/set-up";
import { machineHeadingOf } from "../../../../packages/view/src/machines";
import { Icon } from "../kit/icons";
import { listedShown, ProgramMark, READING_NAME } from "../kit/program-mark";
import { Press, pressClass } from "../kit/primitives";
import type { Notice } from "../kit/refusal";
import { failedLast, type Picks } from "../kit/route-picker";
import { Switch } from "../kit/switch";
import { offersOf, type GardenRowAt, type RowAt } from "./row-at";
import type { DeclaredState } from "./use-declared";
import { shownItems } from "./edits";
import { AddableRows, type Adding } from "./list-items";
import { ItemEntry, NO_EXTRA, NOTHING_FIXED, useReadings } from "./item-entry";
import { textOf, type MachinePicks } from "./machine-picks";
import { Note } from "./note";
import { RecordLine } from "../kit/records";
import { MenuButton, menuGroups } from "../kit/menu";
import type { Mark } from "../kit/source-mark";
import { LABEL, MARK } from "./row";
import { useKept } from "./kept-entry";
import { AccountsHere, MachineFrame, type ProgramParts } from "./accounts-here";
import { Status } from "../kit/status";
import { cx } from "../kit/icons";
import { ROW_PRESS } from "../kit/primitives";

export const countWords = (count: number): string =>
  count === 1 ? "1 model" : `${count} models`;

const stateWords = (
  picks: Picks | undefined,
  name: string,
  now: number,
): {
  readonly words: string;
  readonly failed: boolean;
  readonly checked?: string;
} => {
  if (picks === undefined || picks.kind === "reading")
    return { words: "Loading models…", failed: false };
  if (picks.kind === "refused")
    return {
      words: `Could not load models: ${picks.why}`,
      failed: true,
    };
  const models =
    picks.pickable.entries.find((entry) => entry.name === name)?.models ?? null;
  if (models === null)
    return { words: "Models not checked yet", failed: false };
  if (failedLast(models) && models.failed !== null)
    return {
      words: `Could not load models: ${models.failed.why}`,
      failed: true,
    };
  const listed = models.listed;
  return listed === null
    ? { words: "Models not checked yet", failed: false }
    : {
        words: countWords(listed.models.length),
        checked: `Checked ${ageOf(listed.at, now)} ago`,
        failed: false,
      };
};

const machineName = (at: RowAt, machine: string): string =>
  at.facts.machines.find((one) => one.value === machine)?.label ?? machine;

type Save = (own: readonly Json[]) => Promise<Notice | null>;

function ProgramRow({
  item,
  at,
  own,
  picks,
  found,
  now,
  words,
  save,
  remove,
}: {
  readonly item: ListItem;
  readonly at: number | null;
  readonly own: readonly Json[];
  readonly picks: MachinePicks;
  readonly found: ReadonlyMap<string, ProgramsRead>;
  readonly now: number;
  readonly words: Mark | null;
  readonly save: Save;
  readonly remove: (own: readonly Json[]) => void;
}) {
  const [notice, setNotice] = useState<Notice | null>(null);
  const name = textOf(item.value, "name");
  const kind = textOf(item.value, "kind");
  const machine = textOf(item.value, "machine");
  const on = isRecord(item.value) && item.value.on === true;
  const state = stateWords(picks.get(machine), name, now);
  const called = kindCalledOf(found.get(machine), kind);
  const shown = listedShown(picks.get(machine), name);
  const written = async (next: readonly Json[]): Promise<void> =>
    setNotice(await save(next));
  const changed = (change: { readonly [field: string]: Json }): void => {
    if (at !== null)
      void written(
        own.map((one, index) =>
          index === at && isRecord(one) ? { ...one, ...change } : one,
        ),
      );
  };
  const withParts = useContext(AccountsHere).get(name) ?? null;
  const executable = textOf(item.value, "executable");
  const label = (
    <span className="flex min-w-0 items-center gap-2">
      <ProgramMark kind={kind} size={14} />
      <span data-row-label="" className={LABEL}>
        {shown ?? READING_NAME}
      </span>
    </span>
  );
  const models = (
    <span
      role="status"
      title={state.checked}
      className={state.failed ? "text-red" : ""}
    >
      {state.words}
    </span>
  );
  const drawn = (parts: ProgramParts | null): ReactNode => (
    <RecordLine
      busy={false}
      marks={{ "data-program": name }}
      title={
        parts === null ? (
          <span className="flex min-w-0 flex-1 flex-col">
            {label}
            <span
              data-row-sub=""
              className="flex min-w-0 flex-wrap items-baseline gap-x-3 pl-[22px] text-meta font-normal text-muted wrap-anywhere"
            >
              {shown === called ? null : <span>{called}</span>}
              <span>{executable}</span>
              {models}
            </span>
          </span>
        ) : (
          <WithAccounts parts={parts} label={label} models={models} />
        )
      }
      from={at === null ? words : null}
      facts={
        at === null ? <span className={MARK}>{on ? "on" : "off"}</span> : null
      }
      ends={
        at === null ? null : (
          <>
            {on && parts?.standing ? (
              <Status tone={parts.standing.tone} words={parts.standing.words} />
            ) : null}
            <MenuButton
              items={menuGroups(
                parts === null
                  ? []
                  : [{ kind: "note", label: executable }, ...parts.items],
                [
                  {
                    kind: "danger",
                    label: "Remove",
                    icon: "trash",
                    onSelect: () =>
                      remove(own.filter((_, index) => index !== at)),
                  },
                ],
              )}
              label={`Change ${shown ?? "this program"}`}
              width={parts === null ? 180 : 260}
              disabled={false}
            />
            <Switch
              label={`${shown ?? "This program"} is ${on ? "on" : "off"}`}
              on={on}
              onFlip={(next) => changed({ on: next })}
            />
          </>
        )
      }
      under={
        notice === null && !parts?.body ? null : (
          <>
            {notice === null ? null : (
              <div className="flex min-w-0 flex-col gap-1 pl-[22px]">
                <Note notice={notice} />
              </div>
            )}
            {parts?.body}
          </>
        )
      }
    />
  );
  return withParts === null ? drawn(null) : withParts(drawn);
}

function WithAccounts({
  parts: { open, list, onOpen, names },
  label,
  models,
}: {
  readonly parts: ProgramParts;
  readonly label: ReactNode;
  readonly models: ReactNode;
}) {
  const sub = (
    <span
      data-row-sub=""
      className="flex min-w-0 flex-wrap items-baseline gap-x-3 pl-[22px] text-meta font-normal text-muted wrap-anywhere"
    >
      <span>
        {names} · {models}
      </span>
    </span>
  );
  return open === null ? (
    <span className="flex min-w-0 flex-1 flex-col">
      {label}
      {sub}
    </span>
  ) : (
    <button
      type="button"
      aria-expanded={open}
      aria-controls={list}
      className={cx(ROW_PRESS, "-my-1 flex min-w-0 flex-1 flex-col")}
      onClick={onOpen}
    >
      <span className="flex min-w-0 items-center gap-1.5">
        {label}
        <span
          className={cx(
            "flex flex-none text-muted toggle-motion motion-reduce:transition-none",
            open && "rotate-90",
          )}
        >
          <Icon name="chevron_r" size={14} />
        </span>
      </span>
      {sub}
    </button>
  );
}

const offerWords = (offer: ProgramOffer): string =>
  offer.kind === "missing"
    ? `not found on ${offer.where}`
    : `${offer.where} · ${offer.path}`;

function OfferRow({
  offer,
  onAdd,
}: {
  readonly offer: ProgramOffer;
  readonly onAdd: (entry: Json) => void;
}) {
  return (
    <li
      data-offer={offer.key}
      className="flex min-h-[34px] items-center gap-3 py-1 text-ui text-ink"
    >
      <span
        data-offer-said=""
        className="flex min-w-0 flex-1 items-center gap-2"
      >
        <ProgramMark kind={offer.adapter} size={14} />
        <span className="min-w-0 break-words">
          <span className="font-medium">{offer.called}</span>{" "}
          <span className="text-meta text-muted">{offerWords(offer)}</span>
        </span>
      </span>
      {offer.kind === "added" ? (
        <span
          data-offer-kept=""
          className="inline-flex flex-none items-center gap-[4px] text-meta text-muted"
        >
          <Icon name="check" size={12} />
          {offer.on ? "Added" : "Added, turned off"}
        </span>
      ) : null}
      {offer.kind === "add" ? (
        <button
          type="button"
          aria-label={`Add ${offer.called} on ${offer.where}`}
          className={pressClass("quiet")}
          onClick={() => onAdd(offer.entry)}
        >
          <Icon name="plus" size={14} />
          Add
        </button>
      ) : null}
    </li>
  );
}

const isByPath = (kept: unknown): boolean | null =>
  typeof kept === "boolean" ? kept : null;

function ProgramOffers({
  rowAt,
  kept,
  fields,
  adding,
}: {
  readonly rowAt: RowAt;
  readonly kept: Json;
  readonly fields: readonly ItemField[];
  readonly adding: Adding;
}) {
  const byPathKept = useKept(adding.kept("byPath"), false, isByPath);
  const byPath = byPathKept.value;
  const [notice, setNotice] = useState<Notice | null>(null);
  const group = useRef<HTMLDivElement>(null);
  const reads = useReadings(
    rowAt.facts.machines.map((one) => one.value),
    rowAt.calls.programsOn,
  );
  useEffect(() => {
    group.current?.querySelector("button")?.focus();
  }, []);
  if (byPath)
    return (
      <ItemEntry
        label="New program"
        fields={fields}
        fixed={NOTHING_FIXED}
        start={adding.starts}
        extra={NO_EXTRA}
        offers={offersOf(rowAt)}
        onSave={adding.onSave}
        onCancel={adding.onCancel}
        kept={adding.kept("new")}
      />
    );
  const shown = programOffersOf(rowAt.facts.machines, reads, kept);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.defaultPrevented || event.key !== "Escape") return;
    event.preventDefault();
    adding.onCancel();
  };
  const add = async (entry: Json): Promise<void> =>
    setNotice(await adding.onSave(entry));
  return (
    <div
      ref={group}
      role="group"
      aria-label="Add a program"
      className="flex flex-col gap-2 border-b border-line py-2 row-inset-3"
      onKeyDown={onKeyDown}
    >
      {shown.offers.length === 0 ? null : (
        <ul aria-label="Programs Tend can run" className="m-0 list-none p-0">
          {shown.offers.map((offer) => (
            <OfferRow
              key={offer.key}
              offer={offer}
              onAdd={(entry) => void add(entry)}
            />
          ))}
        </ul>
      )}
      {shown.notes.map((words) => (
        <p
          key={words}
          role="status"
          data-offers-note=""
          className="m-0 text-meta text-muted"
        >
          {words}
        </p>
      ))}
      <Note notice={notice} />
      <div className="flex items-center gap-2">
        <Press kind="quiet" icon="pencil" onClick={() => byPathKept.set(true)}>
          Add one by its path
        </Press>
        <Press kind="ghost" icon="x" onClick={adding.onCancel}>
          Cancel
        </Press>
      </div>
    </div>
  );
}

export function ProgramRows({
  listed,
  list,
  state,
  rowAt,
  picks,
  words,
}: {
  readonly listed: ListedSetting;
  readonly list: ListControl;
  readonly state: DeclaredState;
  readonly rowAt: GardenRowAt;
  readonly picks: MachinePicks;
  readonly words: (item: ListItem) => Mark | null;
}) {
  const found = useReadings(
    (listed.items ?? []).map((item) => textOf(item.value, "machine")),
    rowAt.calls.programsOn,
  );
  const kept = shownItems(
    listed,
    state.edits.get(listed.setting.id),
    rowAt.here,
  ).map((item) => item.value);
  const Frame = useContext(MachineFrame);
  return (
    <AddableRows
      listed={listed}
      list={list}
      state={state}
      at={rowAt}
      addLabel="Add a program"
      emptyWords="No program is added yet."
      groupOf={(item) =>
        machineHeadingOf(machineName(rowAt, textOf(item.value, "machine")))
      }
      frame={
        Frame === null
          ? { kind: "card" }
          : {
              kind: "groups",
              around: (items, rows) => (
                <Frame
                  machine={textOf(items[0]!.value, "machine")}
                  programs={items.map((item) => textOf(item.value, "name"))}
                >
                  {rows}
                </Frame>
              ),
            }
      }
      row={({ item, at, own, save, remove }) => (
        <ProgramRow
          item={item}
          at={at}
          own={own}
          picks={picks}
          found={found}
          now={rowAt.facts.now}
          words={words(item)}
          save={save}
          remove={remove}
        />
      )}
      adding={(adding) => (
        <ProgramOffers
          rowAt={rowAt}
          kept={kept}
          fields={list.fields}
          adding={adding}
        />
      )}
    />
  );
}
