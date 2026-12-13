import { cx } from "../kit/icons"
import { FOCUS_RING } from "../kit/primitives"

export const ROW_LINE = "flex items-center gap-2.5 text-ink min-h-[42px] touch:min-h-11 py-[9px] text-row-title"

const DIVIDED = "border-b border-line"

export const ROW = cx(ROW_LINE, DIVIDED, "row-inset")

export const UNDER_ROW = cx(ROW_LINE, DIVIDED, "row-inset-6")

export const SETTING = cx(DIVIDED, "row-inset")

export const LABEL = "min-w-0 flex-1 break-words font-semibold"

export const WRAPPED_LABEL = `${LABEL} min-w-[180px]`

export const SECTION_BODY = "py-1"

export const MARK = "text-meta text-muted"

export const FIELD = cx("h-7 touch:min-h-11 rounded-press border border-line-strong bg-card px-2 font-sans text-ui text-ink", FOCUS_RING)

export const WIDE_FIELD = cx(FIELD, "w-full min-w-0 basis-full")

export const SUB = "block text-meta font-normal text-muted"
