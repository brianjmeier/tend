import { Fragment, type MouseEvent, type ReactNode } from "react";

import { cx, Icon, type IconName } from "./icons";
import { WAITS } from "./waits";

export const TYPED = {
  autoCapitalize: "off",
  autoCorrect: "off",
  spellCheck: false,
} as const;

export const CARRY_SLOP = 8;

export const ARROW_WAYS: Readonly<
  Record<string, { readonly x: number; readonly y: number }>
> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};

export const arrowStep = (shift: boolean): number => (shift ? 40 : 8);

export const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-0";

export const ROW_PRESS = cx(
  "-mx-1.5 cursor-pointer rounded-row px-1.5 py-1 text-left hover:bg-hover",
  FOCUS_RING,
);

export const FIELD_LINE_FOCUS = "outline-none focus-visible:border-accent";

export const COMMENT_FIELD = `min-h-10 w-full min-w-0 resize-none rounded-[20px] border border-line bg-paper py-2 pr-11 pl-3 text-ui text-ink field-sizing-content max-h-40 touch:min-h-11 touch:py-4 touch:pr-14 touch:text-touch ${FIELD_LINE_FOCUS}`;

export const BOX_FOCUS_RING =
  "has-[:is(input,textarea):focus-visible]:border-accent";

export const COMPOSER_BOX = cx(
  "rounded-card border border-line bg-surface",
  BOX_FOCUS_RING,
);

export const UNDERLINE_FOCUS_RING =
  "has-[:is(input,textarea):focus-visible]:border-accent has-[:is(input,textarea):focus-visible]:shadow-[inset_0_-1px_0_var(--color-accent)]";

export const FOCUS_RING_OFF_A_MARK =
  "group-focus-visible:outline-2 group-focus-visible:outline-accent group-focus-visible:outline-offset-2";

export const TERMINAL_FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-terminal-focus focus-visible:outline-offset-0";

const DISABLED = "disabled:cursor-default disabled:opacity-40";

export type DotState = "working" | "needs" | "resting";

const SILENT = "border-transparent bg-transparent";

const DOT_LOOK: Readonly<Record<DotState, string>> = {
  working: "border-green bg-green",
  needs: WAITS.dot,
  resting: SILENT,
};

export const STATE_WORD: Readonly<Record<DotState, string>> = {
  working: "working",
  needs: "needs you",
  resting: "resting",
};

export function StateDot({
  state,
  size,
  className,
}: {
  readonly state: DotState;
  readonly size: number;
  readonly className: string;
}) {
  return (
    <span
      aria-hidden="true"
      data-state={state}
      data-silent={DOT_LOOK[state] === SILENT ? "" : undefined}
      className={cx(
        "inline-block flex-none rounded-full border-[1.5px]",
        DOT_LOOK[state],
        className,
      )}
      style={{ width: size, height: size }}
    />
  );
}

export function Facts({ words }: { readonly words: readonly string[] }) {
  return words.map((word, index) => (
    <span key={index} className="min-w-0 wrap-anywhere">
      {index > 0 ? " " : null}
      {word}
    </span>
  ));
}

export function Kbd({ children }: { readonly children: ReactNode }) {
  return (
    <kbd className="inline-flex items-center whitespace-nowrap rounded-[4px] bg-chip text-chip-ink px-[5px] py-[3px] font-mono text-[10.5px] font-medium leading-none">
      {children}
    </kbd>
  );
}

export type PressKind =
  "primary" | "quiet" | "line" | "ghost" | "well" | "danger";

const SOFT =
  "bg-control text-control-ink enabled:hover:bg-control-hover aria-expanded:bg-selected data-[popup-open]:bg-selected";

export const PRIMARY_PRESS = "press-primary bg-accent text-accent-foreground";

const PRESS_LOOK: Readonly<Record<PressKind, string>> = {
  primary: cx(PRIMARY_PRESS, "[&_kbd]:bg-current/6"),
  quiet: SOFT,
  line: "bg-transparent text-accent-text ring-1 ring-line ring-inset enabled:hover:bg-hover",
  ghost:
    "bg-transparent text-muted enabled:hover:bg-hover enabled:hover:text-ink aria-[current=page]:bg-selected",
  well: SOFT,
  danger: "bg-red/10 text-red enabled:hover:bg-red/15",
};

// Round something as a whole, with room between the ring and the words it holds.
export const RING_ROUND =
  "rounded-press focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-6";

export const STANDING_OFF_RING =
  "focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2";

const PRESS_BASE = cx(
  "press-feedback inline-flex min-w-0 max-w-full cursor-pointer items-center gap-1.5 rounded-press border-0 text-ui font-medium touch:min-h-11 touch:px-3",
  DISABLED,
);

export const PRESS_SHAPE = cx(PRESS_BASE, "min-h-8 px-2.5 py-1");

export const COMPACT_PRESS = cx(
  PRESS_BASE,
  SOFT,
  FOCUS_RING,
  "h-6 px-2 touch:h-auto touch:min-w-11",
);

export const SIDE_PRESS = cx(
  PRESS_BASE,
  SOFT,
  FOCUS_RING,
  "min-h-7.5 w-full px-[7px] py-1 text-left whitespace-normal [overflow-wrap:anywhere]",
);

const actionLook = (kind: PressKind): string =>
  cx(
    PRESS_SHAPE,
    "press-label",
    PRESS_LOOK[kind],
    kind === "primary" ? STANDING_OFF_RING : FOCUS_RING,
  );

export const pressClass = (kind: PressKind): string =>
  cx(actionLook(kind), "whitespace-nowrap");

export const labelledPress = (kind: PressKind): string =>
  cx(
    actionLook(kind),
    "whitespace-normal break-words text-left [overflow-wrap:anywhere]",
  );

export const choiceClass = (picked: boolean): string =>
  cx(
    PRESS_SHAPE,
    FOCUS_RING,
    "text-left whitespace-normal [overflow-wrap:anywhere]",
    picked
      ? "bg-accent-wash text-accent-text ring-1 ring-inset ring-accent"
      : SOFT,
  );

export const LABELLED_PRESS = labelledPress("quiet");

export function Press({
  kind,
  icon,
  children,
  onClick,
}: {
  readonly kind: PressKind;
  readonly icon: IconName;
  readonly children: ReactNode;
  readonly onClick: (event: MouseEvent) => void;
}) {
  return (
    <button type="button" className={labelledPress(kind)} onClick={onClick}>
      <Icon name={icon} size={14} />
      {children}
    </button>
  );
}

export type NavLevel = "window" | "page";

const NAV_LEVEL: Readonly<Record<NavLevel, string>> = {
  window: "min-h-8 py-1 text-ui text-ink",
  page: "min-h-7 px-2 py-1 text-row-title text-muted touch:px-3",
};

export const NAV_GLYPH = 14;

export const navRowClass = (level: NavLevel): string =>
  cx(
    "flex w-full min-w-0 cursor-pointer select-none items-center gap-x-2 rounded-row text-left font-medium aria-[current]:text-ink touch:min-h-11",
    NAV_LEVEL[level],
    FOCUS_RING,
  );

const NAV_CURRENT: Readonly<Record<NavLevel, string>> = {
  window: "bg-selected",
  page: "bg-card",
};

export const DROP_GROUND = "bg-accent-wash ring-1 ring-inset ring-accent";

export const sideLineRoom = (mobile: boolean): string =>
  mobile ? "gap-3 rounded-press" : "";

export const sideRowRoom = (mobile: boolean): string =>
  cx(sideLineRoom(mobile), mobile ? "min-h-14! py-1.5" : "min-h-10!");

export const navGround = (level: NavLevel, current: boolean): string =>
  current ? NAV_CURRENT[level] : "hover:bg-hover hover:text-ink";

export const BREAKABLE_WORDS = "break-words";

const BREAK_AFTER = /(?<=[^\s/.\-:][/.\-:]+)(?![/.\-:\s])/;

export function Breakable({ text }: { readonly text: string }) {
  const parts = text.split(BREAK_AFTER);
  return (
    <>
      {parts.map((part, index) => (
        <Fragment key={index}>
          {index > 0 ? <wbr /> : null}
          {part}
        </Fragment>
      ))}
    </>
  );
}

export function EmptyState({
  icon,
  children,
}: {
  readonly icon: IconName;
  readonly children: ReactNode;
}) {
  return (
    <div
      className="flex flex-col items-center gap-2 py-10 text-muted"
      data-empty-state=""
      role="status"
    >
      <span className="text-faint">
        <Icon name={icon} size={18} />
      </span>
      <div className="text-row-title">{children}</div>
    </div>
  );
}
