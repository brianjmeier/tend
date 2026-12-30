import { Select as BaseSelect } from "@base-ui/react/select";
import { useState, type KeyboardEvent, type SyntheticEvent } from "react";

import { useFieldDescription } from "./field-description";
import { cx, Icon } from "./icons";
import { ITEM, POPUP } from "./menu";

const inside = (event: SyntheticEvent): void => event.stopPropagation();

export const KEPT_INSIDE = {
  onPointerDown: inside,
  onMouseDown: inside,
  onClick: inside,
};

export type SelectOption = {
  readonly value: string;
  readonly label: string;
  readonly disabled?: boolean;
};

export type SelectGroup = {
  readonly name: string;
  readonly options: readonly SelectOption[];
};

function Options({ options }: { readonly options: readonly SelectOption[] }) {
  return options.map(({ value, label, disabled = false }) => (
    <BaseSelect.Item
      key={value}
      value={value}
      label={label}
      disabled={disabled}
      className={cx(ITEM, "text-ink data-selected:font-medium")}
    >
      <BaseSelect.ItemText className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        {label}
      </BaseSelect.ItemText>
      <BaseSelect.ItemIndicator className="flex flex-none">
        <Icon name="check" size={13} />
      </BaseSelect.ItemIndicator>
    </BaseSelect.Item>
  ));
}

export function Select({
  label,
  value,
  placeholder = "Choose…",
  options,
  groups = [],
  onChoose,
  className,
  describedBy,
  autoFocus = false,
}: {
  readonly label: string;
  readonly value: string | null;
  readonly placeholder?: string;
  readonly options: readonly SelectOption[];
  readonly groups?: readonly SelectGroup[];
  readonly onChoose: (value: string) => void;
  readonly className: string;
  readonly describedBy?: string;
  readonly autoFocus?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [host, setHost] = useState<HTMLElement>();
  const description = useFieldDescription();
  const every = [...options, ...groups.flatMap((group) => group.options)];
  const shown = every.find((one) => one.value === value)?.label;
  const onKeyDown = (event: KeyboardEvent): void => {
    event.stopPropagation();
    if (event.key === "Escape") setOpen(false);
  };
  return (
    <BaseSelect.Root
      modal={false}
      value={value}
      open={open}
      onOpenChange={(next, { trigger }) => {
        if (next)
          setHost(
            trigger?.closest<HTMLElement>('[role="dialog"]') ?? undefined,
          );
        setOpen(next);
      }}
      onValueChange={(next) => {
        if (next !== null) onChoose(next);
      }}
    >
      <BaseSelect.Trigger
        aria-label={label}
        aria-describedby={describedBy}
        aria-description={description}
        autoFocus={autoFocus}
        className={cx(
          className,
          "inline-flex cursor-pointer items-center justify-between gap-2 text-left",
        )}
      >
        <span
          data-select-value={value ?? ""}
          className={cx(
            "min-w-0 truncate",
            shown === undefined && "text-muted",
          )}
        >
          {shown ?? placeholder}
        </span>
        <BaseSelect.Icon className="flex flex-none text-muted">
          <Icon name="chevron_d" size={14} />
        </BaseSelect.Icon>
      </BaseSelect.Trigger>
      <BaseSelect.Portal container={host}>
        <BaseSelect.Positioner
          side="bottom"
          align="start"
          sideOffset={4}
          collisionPadding={8}
          alignItemWithTrigger={false}
          className="z-[var(--z-menu)]"
          {...KEPT_INSIDE}
          onKeyDown={onKeyDown}
        >
          <BaseSelect.Popup
            className={cx(
              POPUP,
              "min-w-[var(--anchor-width)] max-w-[min(var(--available-width),26rem)]",
            )}
          >
            <BaseSelect.List aria-label={label}>
              <Options options={options} />
              {groups.map((group) => (
                <BaseSelect.Group key={group.name}>
                  <BaseSelect.GroupLabel className="break-words px-[10px] pb-1 pt-1.5 text-group text-muted">
                    {group.name}
                  </BaseSelect.GroupLabel>
                  <Options options={group.options} />
                </BaseSelect.Group>
              ))}
            </BaseSelect.List>
          </BaseSelect.Popup>
        </BaseSelect.Positioner>
      </BaseSelect.Portal>
    </BaseSelect.Root>
  );
}
