import { Menu as BaseMenu } from "@base-ui/react/menu";
import { useState, type ReactNode } from "react";

import type { Choice } from "../../../../packages/view/src/index";
import { cx, Icon, type IconName } from "./icons";
import { FOCUS_RING, pressClass } from "./primitives";

export type Submits =
  | { readonly kind: "ready" }
  | { readonly kind: "waits"; readonly words: string };

export function IntakeLine({
  label,
  children,
}: {
  readonly label: string;
  readonly children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-[5px]">
      <span className="text-meta font-medium text-muted">{label}</span>
      {children}
    </div>
  );
}

const ITEM =
  "flex h-7 w-full items-center gap-4 rounded-row px-[10px] text-left text-ui text-ink cursor-pointer outline-none data-highlighted:bg-hover";

export function IntakeChoice<Value extends string>({
  label,
  value,
  icon,
  options,
  onChoose,
}: {
  readonly label: string | null;
  readonly value: string;
  readonly icon: IconName;
  readonly options: readonly Choice<Value>[];
  readonly onChoose: (value: Value) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <BaseMenu.Root open={open} onOpenChange={setOpen} modal={false}>
      <BaseMenu.Trigger
        type="button"
        aria-label={label === null ? undefined : `${label}: ${value}`}
        title={value}
        className={cx(pressClass("quiet"), "w-full max-w-full", FOCUS_RING)}
      >
        <Icon name={icon} size={14} />
        <span className="truncate">{value}</span>
      </BaseMenu.Trigger>
      <BaseMenu.Portal>
        <BaseMenu.Positioner
          side="bottom"
          align="start"
          sideOffset={4}
          className="z-[var(--z-dialog)]"
        >
          <BaseMenu.Popup
            aria-label={value}
            className="max-h-[min(360px,var(--available-height))] w-[220px] max-w-[calc(100vw-16px)] overflow-y-auto overscroll-contain rounded-menu bg-surface p-1 shadow-pop outline-none"
          >
            {options.map((option) => (
              <BaseMenu.Item
                key={option.value}
                title={option.label}
                onClick={() => onChoose(option.value)}
                className={ITEM}
              >
                <span className="min-w-0 flex-1 truncate">{option.label}</span>
              </BaseMenu.Item>
            ))}
          </BaseMenu.Popup>
        </BaseMenu.Positioner>
      </BaseMenu.Portal>
    </BaseMenu.Root>
  );
}
