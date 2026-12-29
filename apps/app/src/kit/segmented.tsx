import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";

import { useFieldDescription } from "./field-description";
import { cx, Icon, type IconName } from "./icons";
import { FOCUS_RING } from "./primitives";
import { ON_TRACK, RAISED_WHEN_CHECKED, TRACK } from "./track";

type Label<T extends string> = { readonly value: T; readonly label: string };

export type SegmentedOption<T extends string> =
  Label<T> | (Label<T> & { readonly touchIcon: IconName });

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  readonly label: string;
  readonly value: T;
  readonly options: readonly SegmentedOption<T>[];
  readonly onChange: (value: T) => void;
}) {
  return (
    <RadioGroup
      value={value}
      onValueChange={(next) => onChange(next as T)}
      aria-label={label}
      aria-description={useFieldDescription()}
      data-segmented=""
      className={TRACK}
    >
      {options.map((option) => (
        <Radio.Root
          key={option.value}
          value={option.value}
          aria-label={"touchIcon" in option ? option.label : undefined}
          className={cx(
            ON_TRACK,
            RAISED_WHEN_CHECKED,
            FOCUS_RING,
            "touchIcon" in option &&
              "min-h-8 gap-1.5 touch:min-w-11 touch:px-2",
          )}
        >
          {"touchIcon" in option ? (
            <>
              <span className="flex">
                <Icon name={option.touchIcon} size={16} />
              </span>
              <span data-words="" className="touch:sr-only">
                {option.label}
              </span>
            </>
          ) : (
            option.label
          )}
        </Radio.Root>
      ))}
    </RadioGroup>
  );
}
