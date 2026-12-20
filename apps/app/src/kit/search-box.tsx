import type { KeyboardEvent } from "react";

import { cx, Icon } from "./icons";
import { BOX_FOCUS_RING } from "./primitives";

export function SearchBox({
  label,
  placeholder,
  width,
  value,
  onChange,
  onKeyDown,
}: {
  readonly label: string;
  readonly placeholder: string;
  readonly width: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
}) {
  return (
    <label
      className={cx(
        "flex h-7 items-center gap-[6px] rounded-press border border-line px-2 text-meta text-faint touch:h-auto touch:min-h-11",
        BOX_FOCUS_RING,
        width,
      )}
    >
      <Icon name="search" size={13} />
      <input
        type="search"
        aria-label={label}
        className="min-w-0 flex-1 appearance-none border-0 bg-transparent p-0 font-sans text-meta text-ink outline-none placeholder:text-faint touch:min-h-11 [&::-webkit-search-cancel-button]:appearance-none"
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
      />
    </label>
  );
}
