import {
  momentOf,
  momentShownOf,
} from "../../../../packages/view/src/item-fields";
import { FIELD } from "./field";
import { cx } from "./icons";

const HH_MM = /^\d{2}:\d{2}$/;

export function TimeOfDay({
  label,
  value,
  onSet,
}: {
  readonly label: string;
  readonly value: string;
  readonly onSet: (value: string) => void;
}) {
  return (
    <input
      type="time"
      aria-label={label}
      step={60}
      className={cx(FIELD, "font-mono")}
      value={value}
      onChange={(event) => {
        const chosen = event.currentTarget.value;
        if (HH_MM.test(chosen)) onSet(chosen);
      }}
    />
  );
}

const shownOf = (at: number | null, timeZone: string): string =>
  at === null ? "" : momentShownOf(new Date(at).toISOString(), timeZone);

const atOf = (local: string, timeZone: string): number | null => {
  const zoned = momentOf(local, timeZone);
  return zoned === "" ? null : Date.parse(zoned);
};

export function MomentField({
  label,
  value,
  timeZone,
  onSet,
}: {
  readonly label: string;
  readonly value: number | null;
  readonly timeZone: string;
  readonly onSet: (at: number | null) => void;
}) {
  return (
    <input
      type="datetime-local"
      aria-label={label}
      className={cx(FIELD, "font-mono")}
      value={shownOf(value, timeZone)}
      onChange={(event) => onSet(atOf(event.currentTarget.value, timeZone))}
    />
  );
}
