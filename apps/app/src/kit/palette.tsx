import {
  Fragment,
  useId,
  useRef,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";

import type { LabelPart } from "../../../../packages/view/src/search-match";
import { cx, Icon, type IconName } from "./icons";
import { ModalPanel } from "./modal-layer";
import { useOverlayFocus } from "./use-overlay-focus";
import { TYPED, UNDERLINE_FOCUS_RING, Kbd } from "./primitives";
import { glyphPressClass } from "./glyph-press";

export type PaletteRowProps = {
  readonly id: string;
  readonly icon: IconName;
  readonly label: ReactNode;
  readonly sub: string;
  readonly keys: ReactNode;
  readonly depth: number;
  readonly disabled: boolean;
  readonly selected: boolean;
  readonly onSelect: () => void;
  readonly onHover: () => void;
};

const STEP_PX = 16;

export type PaletteSection = {
  readonly label: string;
  readonly rows: readonly PaletteRowProps[];
};

const keepFieldFocus = (event: MouseEvent<HTMLElement>) =>
  event.preventDefault();

export const LabelText = ({
  parts,
}: {
  readonly parts: readonly LabelPart[];
}) =>
  parts.map((part, index) =>
    part.matched ? (
      <strong key={index} className="inline font-semibold">
        {part.text}
      </strong>
    ) : (
      <Fragment key={index}>{part.text}</Fragment>
    ),
  );

export function PaletteRow({
  id,
  icon,
  label,
  sub,
  keys,
  depth,
  disabled,
  selected,
  onSelect,
  onHover,
}: PaletteRowProps) {
  return (
    <div
      role="option"
      id={id}
      aria-selected={selected}
      aria-disabled={disabled ? true : undefined}
      style={{ paddingLeft: `${12 + depth * STEP_PX}px` }}
      className={cx(
        "flex min-h-9 items-center gap-[10px] rounded-tab px-3 py-1 touch:min-h-11",
        disabled ? "cursor-default" : "cursor-pointer",
        selected
          ? "bg-selected"
          : disabled
            ? "bg-transparent"
            : "bg-transparent hover:bg-hover",
      )}
      onMouseDown={keepFieldFocus}
      onClick={disabled ? undefined : onSelect}
      onPointerMove={disabled ? undefined : onHover}
    >
      <span className="text-muted">
        <Icon name={icon} size={15} />
      </span>
      <span
        className={cx(
          "max-w-[75%] shrink-0 truncate text-ui",
          disabled ? "text-muted" : "text-ink",
        )}
      >
        {label}
      </span>
      <span className="min-w-0 flex-1 truncate text-meta text-faint">
        {sub}
      </span>
      {keys === null ? null : (
        <span data-row-keys="" className="flex-none touch:hidden">
          <Kbd>{keys}</Kbd>
        </span>
      )}
    </div>
  );
}

export const activeIn = (
  sections: readonly PaletteSection[],
): string | undefined =>
  sections.flatMap((section) => section.rows).find((row) => row.selected)?.id;

type FieldProps = {
  readonly title: string;
  readonly placeholder: string;
  readonly query: string;
  readonly onQuery: (query: string) => void;
  readonly onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
};

export function PaletteField({
  title,
  placeholder,
  query,
  onQuery,
  onKeyDown,
  listId,
  activeId,
  className,
}: FieldProps & {
  readonly listId: string;
  readonly activeId: string | undefined;
  readonly className: string;
}) {
  return (
    <div
      className={cx(
        "flex min-w-0 items-center gap-[10px] border-b border-line px-4 text-ink",
        className,
        UNDERLINE_FOCUS_RING,
      )}
    >
      <span className="text-muted">
        <Icon name="search" size={16} />
      </span>
      <input
        aria-label={title}
        role="combobox"
        aria-expanded="true"
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={activeId}
        {...TYPED}
        autoComplete="off"
        className="min-w-0 flex-1 border-0 bg-transparent p-0 font-sans text-touch text-ink outline-none placeholder:text-faint touch:min-h-11"
        value={query}
        placeholder={placeholder}
        onChange={(event) => onQuery(event.target.value)}
        onKeyDownCapture={onKeyDown}
      />
    </div>
  );
}

export function PaletteList({
  title,
  listId,
  sections,
  className,
}: {
  readonly title: string;
  readonly listId: string;
  readonly sections: readonly PaletteSection[];
  readonly className: string;
}) {
  const filled = sections.filter((section) => section.rows.length > 0);
  return (
    <div role="listbox" id={listId} aria-label={title} className={className}>
      {filled.length === 0 ? (
        <div className="px-3 py-2 text-row-title text-muted">No matches</div>
      ) : (
        filled.map((section) => (
          <div key={section.label} role="group" aria-label={section.label}>
            <div
              aria-hidden="true"
              className="px-3 pb-1 pt-[6px] text-eyebrow uppercase text-faint"
            >
              {section.label}
            </div>
            {section.rows.map((row) => (
              <PaletteRow key={row.id} {...row} />
            ))}
          </div>
        ))
      )}
    </div>
  );
}

export function Palette({
  title,
  placeholder,
  query,
  onQuery,
  onKeyDown,
  onClose,
  sections,
  foot,
  returnsFocus,
}: {
  readonly title: string;
  readonly placeholder: string;
  readonly query: string;
  readonly onQuery: (query: string) => void;
  readonly onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
  readonly onClose: (() => void) | null;
  readonly sections: readonly PaletteSection[];
  readonly foot: ReactNode;
  readonly returnsFocus: () => boolean;
}) {
  const listId = useId();
  const root = useRef<HTMLDivElement | null>(null);
  const trap = useOverlayFocus(root, "input", returnsFocus);
  return (
    <ModalPanel
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="flex max-h-[calc(100dvh-140px)] w-[620px] max-w-[calc(100vw-32px)] flex-col overflow-hidden rounded-palette floating"
      onKeyDown={trap}
    >
      <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-2 text-meta font-semibold text-muted touch:py-1 touch:text-pane-title touch:text-ink">
        <span>{title}</span>
        {onClose === null ? null : (
          <button
            type="button"
            aria-label="Close"
            className={cx(
              glyphPressClass("square"),
              "hidden touch:inline-flex",
            )}
            onClick={onClose}
          >
            <Icon name="x" size={16} />
          </button>
        )}
      </div>
      <PaletteField
        title={title}
        placeholder={placeholder}
        query={query}
        onQuery={onQuery}
        onKeyDown={onKeyDown}
        listId={listId}
        activeId={activeIn(sections)}
        className="h-12 flex-none"
      />
      <PaletteList
        title={title}
        listId={listId}
        sections={sections}
        className="max-h-[60vh] min-h-0 flex-1 overflow-y-auto overscroll-contain p-[6px]"
      />
      <div className="flex h-[34px] flex-none items-center gap-[14px] border-t border-line px-[14px] text-meta text-faint touch:hidden">
        {foot}
      </div>
    </ModalPanel>
  );
}
