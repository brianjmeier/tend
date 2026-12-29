import { Switch as BaseSwitch } from "@base-ui/react/switch";

import { useFieldDescription } from "./field-description";
export function Switch({
  label,
  on,
  onFlip,
}: {
  readonly label: string;
  readonly on: boolean;
  readonly onFlip: (on: boolean) => void;
}) {
  return (
    <BaseSwitch.Root
      checked={on}
      onCheckedChange={(next) => onFlip(next)}
      aria-label={label}
      aria-description={useFieldDescription()}
      className="group relative inline-flex h-7 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 outline-none touch:min-h-11 touch:min-w-11 touch:rounded-press"
    >
      <span
        aria-hidden="true"
        className="relative h-5 w-9 rounded-full bg-input-line touch:h-[26px] touch:w-11 toggle-motion group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-accent group-data-checked:bg-accent motion-reduce:transition-none"
      >
        <BaseSwitch.Thumb
          aria-hidden="true"
          className="absolute left-0.5 top-0.5 size-4 rounded-full bg-control-thumb shadow-thumb toggle-motion data-checked:translate-x-4 touch:size-[22px] touch:data-checked:translate-x-[18px] motion-reduce:transition-none"
        />
      </span>
    </BaseSwitch.Root>
  );
}
