import { cx } from "./cx"

export type DividerOrientation = "vertical" | "horizontal"
export type DividerSize = "thin" | "touch"

const DIVIDER = {
  vertical: {
    cursor: "cursor-col-resize",
    line: { touch: "w-3", thin: "w-px" },
    hit: { touch: "after:inset-y-0 after:-left-4 after:-right-4", thin: "after:inset-y-0 after:-left-1 after:-right-1" },
  },
  horizontal: {
    cursor: "cursor-row-resize",
    line: { touch: "h-3", thin: "h-px" },
    hit: { touch: "after:inset-x-0 after:-top-4 after:-bottom-4", thin: "after:inset-x-0 after:-top-1 after:-bottom-1" },
  },
} as const

export const dividerClass = (orientation: DividerOrientation, size: DividerSize): string =>
  cx(
    "relative z-[1] flex-none bg-line-strong hover:bg-accent data-held:bg-accent",
    "after:absolute after:content-['']",
    DIVIDER[orientation].cursor,
    DIVIDER[orientation].line[size],
    DIVIDER[orientation].hit[size],
  )
