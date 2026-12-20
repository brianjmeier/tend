import { Menu as BaseMenu } from "@base-ui/react/menu";
import { useId, useState, type KeyboardEvent, type ReactNode } from "react";

import type { Choice } from "../../../../packages/view/src/index";
import { cx, Icon, type IconName } from "./icons";
import { FOCUS_RING, Kbd, pressClass } from "./primitives";
import { NOTICE_LOOK, noticeRole, type Notice } from "./refusal";

export type Submits =
  | { readonly kind: "ready" }
  | { readonly kind: "waits"; readonly words: string };

export function Intake({
  title,
  children,
  submitLabel,
  submitIcon,
  hint,
  submits,
  notice,
  onSubmit,
  foot,
}: {
  readonly title: string;
  readonly children: ReactNode;
  readonly submitLabel: string;
  readonly submitIcon: IconName;
  readonly hint: string;
  readonly submits: Submits;
  readonly notice: Notice | null;
  readonly onSubmit: () => void;
  readonly foot: ReactNode;
}) {
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
    event.preventDefault();
    if (submits.kind === "ready") onSubmit();
  };
  const waitsId = useId();
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="touch:bottom-sheet w-[420px] max-w-[calc(100vw-32px)] rounded-palette bg-surface p-[14px] shadow-pop"
      onKeyDown={onKeyDown}
    >
      <div className="text-[14px] font-semibold text-ink">{title}</div>
      <div className="mt-[10px] flex flex-col gap-3">
        {children}
        {notice === null ? null : (
          <div
            role={noticeRole(notice.tone)}
            data-tone={notice.tone}
            className={cx(
              "whitespace-pre-line text-meta",
              NOTICE_LOOK[notice.tone],
            )}
          >
            {notice.words}
          </div>
        )}
        <div className="flex items-center gap-2">
          <span
            aria-live="polite"
            className="flex flex-1 items-center gap-1 text-meta"
          >
            {submits.kind === "waits" ? (
              <span id={waitsId} className="text-muted">
                {submits.words}
              </span>
            ) : (
              <span className="flex items-center gap-1 text-faint">
                <Kbd>⌘↵</Kbd> {hint}
              </span>
            )}
          </span>
          {foot}
          <button
            type="button"
            aria-disabled={submits.kind === "waits" || undefined}
            aria-describedby={submits.kind === "waits" ? waitsId : undefined}
            className={cx(
              pressClass("primary"),
              "aria-disabled:cursor-default aria-disabled:opacity-40",
            )}
            onClick={() => {
              if (submits.kind === "ready") onSubmit();
            }}
          >
            <Icon name={submitIcon} size={14} />
            {submitLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function IntakeField({
  label,
  children,
}: {
  readonly label: string;
  readonly children: ReactNode;
}) {
  return (
    <label className="flex flex-col gap-[5px]">
      <span className="text-meta font-medium text-muted">{label}</span>
      {children}
    </label>
  );
}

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

export function IntakeText({
  value,
  placeholder,
  onInput,
}: {
  readonly value: string;
  readonly placeholder: string;
  readonly onInput: (value: string) => void;
}) {
  return (
    <textarea
      className={cx(
        "h-[72px] min-h-[72px] w-full resize-none rounded-card border border-line-strong bg-card px-[10px] py-2 font-sans text-prose leading-[1.5] text-ink placeholder:text-faint",
        FOCUS_RING,
      )}
      value={value}
      placeholder={placeholder}
      onInput={(event) => onInput(event.currentTarget.value)}
    />
  );
}

export function IntakeOneLine({
  value,
  placeholder,
  onInput,
}: {
  readonly value: string;
  readonly placeholder: string;
  readonly onInput: (value: string) => void;
}) {
  return (
    <input
      type="text"
      className={cx(
        "h-8 w-full rounded-card border border-line-strong bg-card px-[10px] font-sans text-prose text-ink placeholder:text-faint",
        FOCUS_RING,
      )}
      value={value}
      placeholder={placeholder}
      onInput={(event) => onInput(event.currentTarget.value)}
    />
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
