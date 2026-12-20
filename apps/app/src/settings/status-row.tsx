import type { ReactNode } from "react";

import { cx } from "../kit/icons";
import { Status, type StatusTone } from "../kit/status";
import { ROW_LINE, SETTING } from "./row";

export type RowStatus = { readonly tone: StatusTone; readonly words: string };

export function StatusRow({
  marks,
  title,
  status,
  under,
  press,
  more,
}: {
  readonly marks: { readonly [attribute: `data-${string}`]: string };
  readonly title: ReactNode;
  readonly status: RowStatus | null;
  readonly under: ReactNode;
  readonly press: ReactNode;
  readonly more: ReactNode;
}) {
  return (
    <div {...marks} className={SETTING}>
      <div className={cx(ROW_LINE, "flex-wrap")}>
        <span className="flex min-w-[min(100%,120px)] flex-1 [&_[data-row-label]]:min-w-0">
          {title}
        </span>
        <span
          data-row-end=""
          className="ml-auto flex flex-none items-center gap-2.5"
        >
          {status === null ? null : (
            <Status tone={status.tone} words={status.words} />
          )}
          {press}
          {more ?? (
            <span
              aria-hidden="true"
              className="size-6 flex-none touch:size-11"
            />
          )}
        </span>
      </div>
      {under === null ? null : (
        <div className="flex min-w-0 flex-col gap-1 pb-2">{under}</div>
      )}
    </div>
  );
}
