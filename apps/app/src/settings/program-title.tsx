import type { ReactNode } from "react";

import { cx, Icon } from "../kit/icons";
import { ROW_PRESS } from "../kit/primitives";

export const countWords = (count: number): string =>
  count === 1 ? "1 model" : `${count} models`;

export function ProgramTitle({
  open,
  list,
  onOpen,
  label,
  sub,
}: {
  readonly open: boolean | null;
  readonly list: string;
  readonly onOpen: () => void;
  readonly label: ReactNode;
  readonly sub: ReactNode;
}) {
  const under = (
    <span
      data-row-sub=""
      className="min-w-0 pl-[22px] text-meta font-normal text-muted wrap-anywhere"
    >
      {sub}
    </span>
  );
  return open === null ? (
    <span className="flex min-w-0 flex-1 flex-col">
      {label}
      {under}
    </span>
  ) : (
    <button
      type="button"
      aria-expanded={open}
      aria-controls={list}
      className={cx(ROW_PRESS, "-my-1 flex min-w-0 flex-1 flex-col")}
      onClick={onOpen}
    >
      <span className="flex min-w-0 items-center gap-1.5">
        {label}
        <span
          className={cx(
            "flex flex-none text-muted toggle-motion motion-reduce:transition-none",
            open && "rotate-90",
          )}
        >
          <Icon name="chevron_r" size={14} />
        </span>
      </span>
      {under}
    </button>
  );
}
