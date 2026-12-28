import type { ReactNode } from "react";

import { cx, Icon, type IconName } from "./icons";
import {
  FOCUS_RING,
  NAV_GLYPH,
  PRIMARY_PRESS,
  STANDING_OFF_RING,
} from "./primitives";
import { useRemoves } from "./removes";
import { Tip } from "./tip";

export type GlyphLook =
  | "quiet"
  | "filled"
  | "resting"
  | "action"
  | "square"
  | "cell"
  | "row"
  | "tree";

const QUIET = cx(
  "bg-transparent text-muted hover:bg-hover hover:text-ink",
  "aria-[current=page]:bg-selected aria-[current=page]:text-ink aria-pressed:bg-selected aria-pressed:text-ink data-[popup-open]:bg-selected data-[popup-open]:text-ink",
  "aria-disabled:hover:bg-transparent aria-disabled:hover:text-muted disabled:hover:bg-transparent disabled:hover:text-muted",
);

const ROUND = "size-[26px] rounded-full touch:size-11";

const LOOKS: Readonly<Record<GlyphLook, string>> = {
  quiet: cx(ROUND, "min-w-6 shrink-[10000]", QUIET),
  filled: cx(
    "press-feedback size-8 flex-none rounded-full touch:size-11",
    PRIMARY_PRESS,
  ),
  resting: cx("size-8 flex-none rounded-full touch:size-11", QUIET),
  action: cx("size-8 flex-none rounded-press touch:size-11", QUIET),
  square: cx("size-7 flex-none rounded-press touch:size-11", QUIET),
  cell: cx("h-7.5 min-w-0 flex-1 rounded-press touch:h-11", QUIET),
  row: cx("size-6 flex-none rounded-press touch:size-11", QUIET),
  tree: "relative -ml-5 h-6 flex-none rounded-press bg-transparent hover:bg-chip touch:before:absolute touch:before:inset-x-0 touch:before:-inset-y-[10px]",
};

export const glyphPressClass = (look: GlyphLook): string =>
  cx(
    "inline-flex cursor-pointer items-center justify-center border-0 p-0 disabled:cursor-default disabled:opacity-40",
    LOOKS[look],
    look === "filled" ? STANDING_OFF_RING : FOCUS_RING,
  );

export type GlyphMarkTone = "trouble" | "news";

export function GlyphMark({
  tone,
  children,
}: {
  readonly tone: GlyphMarkTone | null;
  readonly children: ReactNode;
}) {
  if (tone === null) return children;
  return (
    <span className="relative inline-flex">
      {children}
      <span
        data-glyph-mark={tone}
        className={cx(
          "absolute -right-1 -top-1 size-2 rounded-full ring-2 ring-chrome",
          tone === "trouble" ? "bg-red" : "bg-accent",
        )}
      />
    </span>
  );
}

export function GlyphPress({
  glyph,
  mark,
  words,
  keys,
  look,
  current,
  disabled,
  onPress,
}: {
  readonly glyph: IconName;
  readonly mark: GlyphMarkTone | null;
  readonly words: string;
  readonly keys: string | null;
  readonly look: GlyphLook;
  readonly current: boolean;
  readonly disabled: boolean;
  readonly onPress: () => void;
}) {
  const removes = useRemoves();
  return (
    <Tip detail={null} text={words} keys={keys}>
      <button
        type="button"
        aria-label={words}
        aria-current={current ? "page" : undefined}
        aria-disabled={disabled}
        className={cx(
          glyphPressClass(look),
          "aria-disabled:cursor-default aria-disabled:opacity-40",
        )}
        onClick={(event) => {
          if (disabled) return;
          if (glyph === "trash") removes(onPress)(event);
          else onPress();
        }}
      >
        <GlyphMark tone={mark}>
          <Icon name={glyph} size={NAV_GLYPH} />
        </GlyphMark>
      </button>
    </Tip>
  );
}
