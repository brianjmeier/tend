import { NumberField as BaseNumberField } from "@base-ui/react/number-field";
import { useState } from "react";

import { cx, Icon } from "./icons";
import { BOX_FOCUS_RING, NAV_GLYPH } from "./primitives";
import { Tip } from "./tip";
import { glyphPressClass } from "./glyph-press";

export type NumberFieldProps = {
  readonly label: string;
  readonly value: number;
  readonly least: number;
  readonly most: number;
  readonly digits: number;
  readonly unit: string | null;
  readonly steppers: boolean;
  readonly onCommit: (value: number) => void;
};

export function NumberField({
  label,
  value,
  least,
  most,
  digits,
  unit,
  steppers,
  onCommit,
}: NumberFieldProps) {
  const [draft, setDraft] = useState<number | null>(null);
  const committed = (next: number | null): void => {
    setDraft(null);
    if (next !== null && next !== value) onCommit(next);
  };
  const step = (look: "less" | "more") => (
    <Tip
      detail={null}
      keys={null}
      text={`${look === "less" ? "Less" : "More"}: ${label}`}
    >
      {look === "less" ? (
        <BaseNumberField.Decrement
          aria-label={`Less: ${label}`}
          className={glyphPressClass("row")}
        >
          <Icon name="minus" size={NAV_GLYPH} />
        </BaseNumberField.Decrement>
      ) : (
        <BaseNumberField.Increment
          aria-label={`More: ${label}`}
          className={glyphPressClass("row")}
        >
          <Icon name="plus" size={NAV_GLYPH} />
        </BaseNumberField.Increment>
      )}
    </Tip>
  );
  return (
    <BaseNumberField.Root
      value={draft ?? value}
      min={least}
      max={most}
      step={1}
      onValueChange={setDraft}
      onValueCommitted={committed}
      className="inline-flex items-center gap-1"
    >
      <BaseNumberField.Group
        className={cx(
          "inline-flex h-7 touch:min-h-11 items-center rounded-press border border-line-strong bg-card",
          steppers ? "px-1" : "",
          BOX_FOCUS_RING,
        )}
      >
        {steppers ? step("less") : null}
        <BaseNumberField.Input
          aria-label={label}
          size={Math.max(2, digits)}
          className={cx(
            "touch:min-h-11 border-0 bg-transparent font-sans text-ink tabular-nums outline-none",
            steppers
              ? "w-auto px-1 text-center text-ui"
              : "w-[46px] px-1.5 text-right text-meta",
          )}
        />
        {steppers ? step("more") : null}
      </BaseNumberField.Group>
      {unit === null ? null : (
        <span data-unit="" className="text-meta text-muted">
          {unit}
        </span>
      )}
    </BaseNumberField.Root>
  );
}
