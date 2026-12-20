import { cx } from "../kit/icons";
import { FOCUS_RING } from "../kit/primitives";

export const ROW_LINE =
  "flex items-center gap-x-4 gap-y-2 text-ink min-h-12 touch:min-h-11 py-3 text-row-title";

const DIVIDED = "border-b border-line";

export const ROW = cx(ROW_LINE, DIVIDED, "row-inset");

export const UNDER_ROW = cx(ROW_LINE, DIVIDED, "row-inset-6");

export const SETTING = cx(DIVIDED, "row-inset");

export const LABEL = "min-w-0 flex-1 break-words font-medium";

export const WRAPPED_LABEL = `${LABEL} min-w-[180px]`;

export const SECTION_BODY = "py-1";

export const MARK = "text-meta text-muted";

export const FIELD = cx(
  "h-9 touch:min-h-11 touch:text-touch rounded-press border border-line bg-paper px-3 focus:bg-card font-sans text-ui text-ink",
  FOCUS_RING,
);

export const WIDE_FIELD = cx(FIELD, "w-full min-w-0 basis-full");

export const SUB = "block text-meta font-normal text-muted";
