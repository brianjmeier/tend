import type { ReactNode } from "react";

import type {
  FieldControl,
  Json,
  RoleId,
  SelectOption,
} from "../../../../packages/protocol/src/index";
import type { Choice } from "../../../../packages/view/src/index";
import { useFieldDescription } from "../kit/field-description";
import {
  machinePicksOf,
  momentOf,
  momentShownOf,
  rolePicksOf,
  type Picks,
} from "../../../../packages/view/src/item-fields";
import {
  countShownOf,
  hostPicksOf,
  lengthOf,
  lengthPartsOf,
} from "../../../../packages/view/src/setting-kinds";
import { FIELD } from "../kit/field";
import { cx, Icon } from "../kit/icons";
import { pressClass } from "../kit/primitives";
import { MenuPress, type MenuItem } from "../kit/menu";
import { ProgramMark } from "../kit/program-mark";
import { NumberField } from "../kit/number-field";
import { Segmented } from "../kit/segmented";
import { Switch } from "../kit/switch";
import { FolderField, type FolderPlace } from "../kit/folder-picker";
import { useHosts, type ReadHosts } from "./use-hosts";

export type FieldPlace = {
  readonly machines: readonly Choice<string>[];
  readonly roles: readonly Choice<RoleId>[];
  readonly timeZone: string;
  readonly folders: FolderPlace;
  readonly hosts: ReadHosts;
};

const SEGMENTED_MOST = 3;

const SEGMENTED_WORDS_MOST = 40;

const CHOOSE_ONE = "Choose one";

const HOURS_MOST = 9_999;

const HOURS_DIGITS = String(HOURS_MOST).length;

const optionWords = (
  options: readonly SelectOption[],
  value: string,
): string =>
  value === ""
    ? CHOOSE_ONE
    : (options.find((option) => option.value === value)?.words ?? value);

const chosenItem = (
  label: string,
  chosen: boolean,
  onSelect: () => void,
): MenuItem =>
  chosen
    ? { kind: "glyph", label, icon: "check", onSelect }
    : { kind: "item", label, onSelect };

const fitsOneLine = (options: readonly SelectOption[]): boolean =>
  options.length <= SEGMENTED_MOST &&
  options.reduce((sum, option) => sum + option.words.length, 0) <=
    SEGMENTED_WORDS_MOST;

function SelectWell({
  label,
  word,
  items,
}: {
  readonly label: string;
  readonly word: string;
  readonly items: readonly MenuItem[];
}) {
  return (
    <MenuPress
      items={items}
      label={label}
      menuLabel={label}
      describedBy={null}
      width={260}
      className={cx(pressClass("well"), "min-w-0 max-w-full")}
    >
      <span className="min-w-0 truncate">{word}</span>
      <Icon name="chevron_d" size={14} />
    </MenuPress>
  );
}

export function SelectField({
  label,
  options,
  value,
  onChoose,
}: {
  readonly label: string;
  readonly options: readonly SelectOption[];
  readonly value: string;
  readonly onChoose: (value: string) => void;
}) {
  if (fitsOneLine(options))
    return (
      <Segmented
        label={label}
        value={value}
        options={options.map((option) => ({
          value: option.value,
          label: option.words,
        }))}
        onChange={onChoose}
      />
    );
  return (
    <SelectWell
      label={label}
      word={optionWords(options, value)}
      items={options.map((option) =>
        chosenItem(option.words, option.value === value, () =>
          onChoose(option.value),
        ),
      )}
    />
  );
}

function DurationField({
  label,
  value,
  onCommit,
}: {
  readonly label: string;
  readonly value: Json;
  readonly onCommit: (value: number) => void;
}) {
  const parts = lengthPartsOf(value);
  return (
    <span className="inline-flex max-w-full flex-wrap items-center justify-end gap-1.5">
      <NumberField
        label={`Hours: ${label}`}
        value={parts.hours}
        least={0}
        most={HOURS_MOST}
        digits={HOURS_DIGITS}
        unit="h"
        steppers={false}
        onCommit={(hours) => onCommit(lengthOf({ ...parts, hours }))}
      />
      <NumberField
        label={`Minutes: ${label}`}
        value={parts.minutes}
        least={0}
        most={59}
        digits={HOURS_DIGITS}
        unit="min"
        steppers={false}
        onCommit={(minutes) => onCommit(lengthOf({ ...parts, minutes }))}
      />
    </span>
  );
}

const noteItem = (words: string): MenuItem => ({ kind: "note", label: words });

const notesWhenEmpty = <V,>(picks: Picks<V>): readonly MenuItem[] =>
  picks.rows.length === 0 ? picks.notes.map(noteItem) : [];

function SshHostField({
  label,
  value,
  read,
  onChoose,
}: {
  readonly label: string;
  readonly value: Json;
  readonly read: ReadHosts;
  readonly onChoose: (host: string) => void;
}) {
  const picks = hostPicksOf(useHosts(read), value);
  const items: readonly MenuItem[] = [
    ...picks.rows.map((row) =>
      chosenItem(row.host, row.chosen, () => onChoose(row.host)),
    ),
    ...picks.notes.map(noteItem),
  ];
  return <SelectWell label={label} word={picks.word} items={items} />;
}

export const pickItems = <V,>(
  picks: Picks<V>,
  onChoose: (value: V) => void,
): readonly MenuItem[] => [
  ...picks.rows.map((row) =>
    chosenItem(row.label, row.chosen, () => onChoose(row.value)),
  ),
  ...notesWhenEmpty(picks),
];

export const kindItems = (
  picks: Picks<string>,
  onChoose: (value: string) => void,
): readonly MenuItem[] => [
  ...picks.rows.map((row): MenuItem => ({
    kind: "marked",
    label: row.label,
    mark: <ProgramMark kind={row.value} size={14} />,
    chosen: row.chosen,
    onSelect: () => onChoose(row.value),
  })),
  ...notesWhenEmpty(picks),
];

export function PickNotes({ notes }: { readonly notes: readonly string[] }) {
  if (notes.length === 0) return null;
  return (
    <span role="status" className="basis-full break-words text-meta text-muted">
      {notes.join(" ")}
    </span>
  );
}

function MomentField({
  label,
  value,
  timeZone,
  onChoose,
}: {
  readonly label: string;
  readonly value: Json;
  readonly timeZone: string;
  readonly onChoose: (value: string) => void;
}) {
  return (
    <input
      type="datetime-local"
      aria-label={label}
      aria-description={useFieldDescription()}
      className={FIELD}
      value={momentShownOf(value, timeZone)}
      onChange={(event) =>
        onChoose(momentOf(event.currentTarget.value, timeZone))
      }
    />
  );
}

export type Drawing = {
  readonly label: string;
  readonly control: FieldControl;
  readonly value: Json;
  readonly place: FieldPlace;
  readonly onChoose: (value: Json) => void;
};

export const pickedField = ({
  label,
  control,
  value,
  place,
  onChoose,
}: Drawing): ReactNode | null => {
  if (control.kind === "count") {
    const count = countShownOf(value, control);
    return (
      <NumberField
        label={label}
        value={count.value}
        least={count.least}
        most={count.most}
        digits={String(count.most).length}
        unit={null}
        steppers
        onCommit={onChoose}
      />
    );
  }
  if (control.kind === "duration")
    return <DurationField label={label} value={value} onCommit={onChoose} />;
  if (control.kind === "sshHost")
    return (
      <SshHostField
        label={label}
        value={value}
        read={place.hosts}
        onChoose={onChoose}
      />
    );
  if (
    (control.kind === "folder" || control.kind === "repository") &&
    place.folders.kind === "on"
  )
    return (
      <FolderField
        label={label}
        value={value}
        takes={control.kind}
        place={place.folders}
        onChoose={onChoose}
      />
    );
  if (control.kind === "select")
    return (
      <SelectField
        label={label}
        options={control.options}
        value={typeof value === "string" ? value : ""}
        onChoose={onChoose}
      />
    );
  if (control.kind === "toggle")
    return <Switch label={label} on={value === true} onFlip={onChoose} />;
  if (control.kind === "moment")
    return (
      <MomentField
        label={label}
        value={value}
        timeZone={place.timeZone}
        onChoose={onChoose}
      />
    );
  if (control.kind === "machine") {
    const picks = machinePicksOf(place.machines, value);
    return (
      <>
        <SelectWell
          label={label}
          word={picks.word}
          items={pickItems(picks, onChoose)}
        />
        <PickNotes notes={picks.notes} />
      </>
    );
  }
  if (control.kind === "role") {
    const picks = rolePicksOf(place.roles, control.none, value);
    return (
      <>
        <SelectWell
          label={label}
          word={picks.word}
          items={pickItems(picks, onChoose)}
        />
        <PickNotes notes={picks.notes} />
      </>
    );
  }
  return null;
};
