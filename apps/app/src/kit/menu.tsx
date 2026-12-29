import { ContextMenu as BaseContextMenu } from "@base-ui/react/context-menu";
import { Menu as BaseMenu } from "@base-ui/react/menu";
import {
  createContext,
  memo,
  useContext,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";

import { useFieldDescription } from "./field-description";
import { cx, Icon, type IconName } from "./icons";
import { Kbd, NAV_GLYPH, pressClass, type PressKind } from "./primitives";
import { glyphPressClass } from "./glyph-press";
import { Tip } from "./tip";

export type MenuOption = {
  readonly value: string;
  readonly label: string;
  readonly onChoose: () => void;
};

export type MenuItem =
  | {
      readonly kind: "item";
      readonly label: string;
      readonly onSelect: () => void;
    }
  | {
      readonly kind: "glyph";
      readonly label: string;
      readonly icon: IconName;
      readonly onSelect: () => void;
    }
  | {
      readonly kind: "counted";
      readonly label: string;
      readonly icon: IconName;
      readonly count: ReactNode;
      readonly onSelect: () => void;
    }
  | {
      readonly kind: "danger";
      readonly label: string;
      readonly icon: IconName;
      readonly onSelect: () => void;
    }
  | { readonly kind: "note"; readonly label: string }
  | {
      readonly kind: "marked";
      readonly label: string;
      readonly mark: ReactNode;
      readonly chosen: boolean;
      readonly onSelect: () => void;
    }
  | {
      readonly kind: "verb";
      readonly label: string;
      readonly icon: IconName;
      readonly keys: string | null;
      readonly enabled: boolean;
      readonly onSelect: () => void;
    }
  | {
      readonly kind: "choice";
      readonly label: string;
      readonly value: string;
      readonly options: readonly MenuOption[];
    }
  | {
      readonly kind: "valued";
      readonly label: string;
      readonly value: string;
      readonly onSelect: () => void;
    }
  | {
      readonly kind: "checked";
      readonly label: string;
      readonly checked: boolean;
      readonly onSelect: () => void;
    }
  | {
      readonly kind: "more";
      readonly label: string;
      readonly icon: IconName;
      readonly items: readonly MenuItem[];
    };

export type MenuEntry =
  | MenuItem
  | { readonly kind: "separator" }
  | {
      readonly kind: "group";
      readonly label: string;
      readonly items: readonly MenuItem[];
    };

const offered = (item: MenuItem): boolean =>
  item.kind !== "choice" || item.options.length > 0;

export const menuGroups = (
  ...groups: readonly (readonly MenuItem[])[]
): MenuEntry[] =>
  groups
    .map((group) => group.filter(offered))
    .filter((group) => group.length > 0)
    .flatMap((group, index): MenuEntry[] =>
      index === 0 ? [...group] : [{ kind: "separator" }, ...group],
    );

const MENU_HEADING = "break-words px-[10px] pb-1 pt-1.5 text-group text-muted";

const NOTE =
  "flex min-h-7 w-full items-center rounded-row px-[10px] py-1 text-left text-meta text-muted outline-none";

export const ITEM =
  "flex min-h-7 touch:min-h-11 w-full items-center justify-between gap-4 rounded-row px-[10px] py-1 text-left text-ui cursor-pointer outline-none data-highlighted:bg-hover data-disabled:cursor-default data-disabled:opacity-40";

export const POPUP =
  "pops-in max-h-[var(--available-height)] overflow-y-auto rounded-menu p-1 floating outline-none";

function ItemLabel({ label }: { readonly label: string }) {
  return (
    <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{label}</span>
  );
}

function Submenu({
  label,
  width,
  side,
  children,
}: {
  readonly label: string;
  readonly width: number;
  readonly side: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <BaseMenu.SubmenuRoot>
      <BaseMenu.SubmenuTrigger title={label} className={cx(ITEM, "text-ink")}>
        <ItemLabel label={label} />
        {side}
        <Icon name="chevron_r" size={12} />
      </BaseMenu.SubmenuTrigger>
      <BaseMenu.Portal>
        <BaseMenu.Positioner
          side="right"
          align="start"
          sideOffset={4}
          collisionPadding={8}
          className="z-[var(--z-menu)]"
        >
          <BaseMenu.Popup
            aria-label={label}
            aria-labelledby={undefined}
            className={POPUP}
            style={{ width }}
          >
            {children}
          </BaseMenu.Popup>
        </BaseMenu.Positioner>
      </BaseMenu.Portal>
    </BaseMenu.SubmenuRoot>
  );
}

function ChoiceRow({
  item,
}: {
  readonly item: Extract<MenuItem, { readonly kind: "choice" }>;
}) {
  const current = item.options.find((option) => option.value === item.value);
  return (
    <Submenu
      label={item.label}
      width={180}
      side={
        <span className="flex-none text-meta text-muted">
          {current === undefined ? item.value : current.label}
        </span>
      }
    >
      <BaseMenu.RadioGroup
        value={item.value}
        onValueChange={(value: string) =>
          item.options.find((option) => option.value === value)?.onChoose()
        }
      >
        {item.options.map((option) => {
          const chosen = option.value === item.value;
          return (
            <BaseMenu.RadioItem
              key={option.value}
              value={option.value}
              closeOnClick
              title={option.label}
              className={cx(
                ITEM,
                "text-ink",
                chosen ? "bg-hover" : "bg-transparent",
              )}
            >
              <ItemLabel label={option.label} />
              {chosen ? <Icon name="check" size={13} /> : null}
            </BaseMenu.RadioItem>
          );
        })}
      </BaseMenu.RadioGroup>
    </Submenu>
  );
}

function MoreRow({
  item,
}: {
  readonly item: Extract<MenuItem, { readonly kind: "more" }>;
}) {
  return (
    <Submenu
      label={item.label}
      width={280}
      side={<Icon name={item.icon} size={13} />}
    >
      <MenuRows items={item.items} />
    </Submenu>
  );
}

function MenuRows({ items }: { readonly items: readonly MenuEntry[] }) {
  return (
    <>
      {items.map((item, index) => {
        if (item.kind === "separator")
          return (
            <BaseMenu.Separator
              key={index}
              className="mx-[6px] my-1 h-px bg-line"
            />
          );
        if (item.kind === "choice")
          return <ChoiceRow key={index} item={item} />;
        if (item.kind === "more") return <MoreRow key={index} item={item} />;
        if (item.kind === "group")
          return (
            <BaseMenu.Group key={index}>
              <BaseMenu.GroupLabel className={MENU_HEADING}>
                {item.label}
              </BaseMenu.GroupLabel>
              <MenuRows items={item.items} />
            </BaseMenu.Group>
          );
        if (item.kind === "checked")
          return (
            <BaseMenu.CheckboxItem
              key={index}
              title={item.label}
              checked={item.checked}
              closeOnClick={false}
              onCheckedChange={item.onSelect}
              className={cx(ITEM, "text-ink")}
            >
              <ItemLabel label={item.label} />
              {item.checked ? <Icon name="check" size={13} /> : null}
            </BaseMenu.CheckboxItem>
          );
        if (item.kind === "note")
          return (
            <BaseMenu.Item key={index} disabled className={NOTE}>
              <span className="min-w-0 flex-1 break-words">{item.label}</span>
            </BaseMenu.Item>
          );
        if (item.kind === "verb")
          return (
            <BaseMenu.Item
              key={index}
              title={item.label}
              disabled={!item.enabled}
              onClick={item.onSelect}
              className={cx(ITEM, "text-ink")}
            >
              <ItemLabel label={item.label} />
              {item.keys === null ? null : (
                <span aria-hidden="true" className="touch:hidden">
                  <Kbd>{item.keys}</Kbd>
                </span>
              )}
              <Icon name={item.icon} size={13} />
            </BaseMenu.Item>
          );
        if (item.kind === "marked")
          return (
            <BaseMenu.Item
              key={index}
              title={item.label}
              onClick={item.onSelect}
              className={cx(ITEM, "justify-start gap-2 text-ink")}
            >
              {item.mark}
              <ItemLabel label={item.label} />
              {item.chosen ? <Icon name="check" size={13} /> : null}
            </BaseMenu.Item>
          );
        if (item.kind === "valued")
          return (
            <BaseMenu.Item
              key={index}
              title={item.label}
              onClick={item.onSelect}
              className={cx(ITEM, "text-ink")}
            >
              <ItemLabel label={item.label} />
              <span className="flex-none text-meta text-muted">
                {item.value}
              </span>
            </BaseMenu.Item>
          );
        if (item.kind === "counted")
          return (
            <BaseMenu.Item
              key={index}
              title={item.label}
              onClick={item.onSelect}
              className={cx(ITEM, "text-ink")}
            >
              <ItemLabel label={item.label} />
              {item.count}
              <Icon name={item.icon} size={13} />
            </BaseMenu.Item>
          );
        if (item.kind === "glyph" || item.kind === "danger")
          return (
            <BaseMenu.Item
              key={index}
              title={item.label}
              onClick={item.onSelect}
              className={cx(
                ITEM,
                item.kind === "danger" ? "text-red" : "text-ink",
              )}
            >
              <ItemLabel label={item.label} />
              <Icon name={item.icon} size={13} />
            </BaseMenu.Item>
          );
        return (
          <BaseMenu.Item
            key={index}
            title={item.label}
            onClick={item.onSelect}
            className={cx(ITEM, "text-ink")}
          >
            <ItemLabel label={item.label} />
          </BaseMenu.Item>
        );
      })}
    </>
  );
}

type MenuItems = readonly MenuEntry[] | (() => readonly MenuEntry[]);

const ButtonItems = createContext<MenuItems>([]);

function ButtonRows() {
  const items = useContext(ButtonItems);
  return <MenuRows items={typeof items === "function" ? items() : items} />;
}

type ButtonProps = {
  readonly label: string;
  readonly width: number;
  readonly disabled: boolean;
};

export function MenuButton({
  items,
  ...props
}: ButtonProps & { readonly items: MenuItems }) {
  return (
    <ButtonItems.Provider value={items}>
      <Button {...props} />
    </ButtonItems.Provider>
  );
}

// Only the open popup needs fresh items. Closed triggers can stay in place.
const Button = memo(function Button({ label, width, disabled }: ButtonProps) {
  const [host, setHost] = useState<HTMLElement>();
  return (
    <BaseMenu.Root
      modal={false}
      disabled={disabled}
      onOpenChange={(open, details) => {
        if (open)
          setHost(
            details.trigger?.closest<HTMLElement>('[role="dialog"]') ??
              undefined,
          );
      }}
    >
      <Tip detail={null} text={label} keys={null}>
        <BaseMenu.Trigger
          type="button"
          aria-label={label}
          disabled={disabled}
          className={glyphPressClass("row")}
        >
          <Icon name="dots" size={NAV_GLYPH} />
        </BaseMenu.Trigger>
      </Tip>
      <BaseMenu.Portal container={host}>
        <BaseMenu.Positioner
          side="bottom"
          align="end"
          sideOffset={0}
          collisionPadding={8}
          collisionAvoidance={{ side: "shift", align: "shift" }}
          className="z-[var(--z-menu)]"
        >
          <BaseMenu.Popup
            aria-label={label}
            aria-labelledby={undefined}
            className={POPUP}
            style={{ width }}
          >
            <ButtonRows />
          </BaseMenu.Popup>
        </BaseMenu.Positioner>
      </BaseMenu.Portal>
    </BaseMenu.Root>
  );
});

export function PressMenu({
  kind,
  items,
  label,
  menuLabel,
  word,
  glyph,
  width,
}: {
  readonly kind: PressKind;
  readonly items: readonly MenuEntry[];
  readonly label: string;
  readonly menuLabel: string;
  readonly word: string;
  readonly glyph: ReactNode;
  readonly width: number;
}) {
  return (
    <MenuPress
      items={items}
      label={label}
      menuLabel={menuLabel}
      describedBy={null}
      width={width}
      className={cx(pressClass(kind), "min-w-0 max-w-full")}
    >
      {glyph}
      <span className="min-w-0 truncate">{word}</span>
    </MenuPress>
  );
}

export function MenuPress({
  items,
  label,
  menuLabel,
  describedBy,
  className,
  width,
  children,
}: {
  readonly items: readonly MenuEntry[];
  readonly label: string;
  readonly menuLabel: string;
  readonly describedBy: string | null;
  readonly className: string;
  readonly width: number;
  readonly children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [overDialog, setOverDialog] = useState(false);
  return (
    <BaseMenu.Root
      open={open}
      onOpenChange={(next, { trigger }) => {
        if (next) setOverDialog(Boolean(trigger?.closest('[role="dialog"]')));
        setOpen(next);
      }}
      modal={false}
    >
      <BaseMenu.Trigger
        type="button"
        aria-label={label}
        aria-describedby={describedBy ?? undefined}
        aria-description={useFieldDescription()}
        className={cx(className, open && "bg-selected")}
      >
        {children}
      </BaseMenu.Trigger>
      <BaseMenu.Portal
        className={overDialog ? "[--z-menu:var(--z-dialog)]" : undefined}
      >
        <BaseMenu.Positioner
          side="bottom"
          align="start"
          sideOffset={0}
          collisionPadding={8}
          collisionAvoidance={{ side: "shift", align: "shift" }}
          className="z-[var(--z-menu)]"
        >
          <BaseMenu.Popup
            aria-label={menuLabel}
            aria-labelledby={undefined}
            className={POPUP}
            style={{ width }}
          >
            <MenuRows items={items} />
          </BaseMenu.Popup>
        </BaseMenu.Positioner>
      </BaseMenu.Portal>
    </BaseMenu.Root>
  );
}

export function ContextMenu({
  items,
  label,
  width,
  children,
}: {
  readonly items: readonly MenuEntry[];
  readonly label: string;
  readonly width: number;
  readonly children: ReactElement;
}) {
  return (
    <BaseContextMenu.Root>
      <BaseContextMenu.Trigger render={children} />
      <BaseContextMenu.Portal>
        <BaseContextMenu.Positioner
          collisionPadding={8}
          className="z-[var(--z-menu)]"
        >
          <BaseContextMenu.Popup
            aria-label={label}
            aria-labelledby={undefined}
            className={POPUP}
            style={{ width }}
          >
            <MenuRows items={items} />
          </BaseContextMenu.Popup>
        </BaseContextMenu.Positioner>
      </BaseContextMenu.Portal>
    </BaseContextMenu.Root>
  );
}
