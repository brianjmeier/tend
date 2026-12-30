import { Autocomplete } from "@base-ui/react/autocomplete";
import { useState } from "react";

import { FIELD } from "./field";
import { cx } from "./icons";
import { ITEM, POPUP } from "./menu";
import { KEPT_INSIDE } from "./select";

const MOST_SHOWN = 50;

export function SuggestField({
  label,
  placeholder,
  value,
  suggestions,
  onType,
  onEnter,
}: {
  readonly label: string;
  readonly placeholder: string;
  readonly value: string;
  readonly suggestions: readonly string[];
  readonly onType: (value: string) => void;
  readonly onEnter: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Autocomplete.Root
      items={suggestions}
      limit={MOST_SHOWN}
      value={value}
      onValueChange={onType}
      open={open}
      onOpenChange={setOpen}
    >
      <Autocomplete.Input
        autoFocus
        aria-label={label}
        placeholder={placeholder}
        className={cx(FIELD, "w-full")}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventBaseUIHandler();
            if (open) event.stopPropagation();
            setOpen(false);
          }
          if (
            event.key === "Enter" &&
            !event.nativeEvent.isComposing &&
            !event.currentTarget.hasAttribute("aria-activedescendant")
          )
            onEnter();
        }}
      />
      <Autocomplete.Portal>
        <Autocomplete.Positioner
          align="start"
          sideOffset={4}
          collisionPadding={8}
          className="z-[var(--z-menu)] data-empty:hidden"
          {...KEPT_INSIDE}
        >
          <Autocomplete.Popup
            className={cx(POPUP, "max-h-72 w-[var(--anchor-width)]")}
          >
            <Autocomplete.List>
              {(one: string) => (
                <Autocomplete.Item
                  key={one}
                  value={one}
                  className={cx(ITEM, "text-ink")}
                >
                  <span className="min-w-0 [overflow-wrap:anywhere]">
                    {one}
                  </span>
                </Autocomplete.Item>
              )}
            </Autocomplete.List>
          </Autocomplete.Popup>
        </Autocomplete.Positioner>
      </Autocomplete.Portal>
    </Autocomplete.Root>
  );
}
