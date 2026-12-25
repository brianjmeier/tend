import type { ReactNode } from "react";

import { cx, Icon, type IconName } from "./icons";

export type ChipTone = "plain" | "failed";

export function FileChip({
  icon,
  tone,
  label,
  part = null,
  children,
}: {
  readonly icon: IconName;
  readonly tone: ChipTone;
  readonly label: string;
  /** How much of the file has arrived, of a hundred, while it is on its way. */
  readonly part?: number | null;
  readonly children: ReactNode;
}) {
  return (
    <span
      data-file-chip={tone}
      aria-label={label}
      title={label}
      className={cx(
        "relative inline-flex h-[22px] min-w-0 max-w-full items-center gap-1 rounded-chip border bg-card px-[6px] text-meta",
        tone === "failed" ? "border-red text-red" : "border-line text-muted",
      )}
    >
      <Icon name={icon} size={11} />
      <span className="truncate">{children}</span>
      {part === null ? null : (
        <>
          <span className="flex-none tabular-nums text-faint">{part}%</span>
          <span
            role="progressbar"
            aria-label={label}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={part}
            className="absolute inset-x-0 bottom-0 h-[2px] overflow-hidden rounded-b-chip bg-line"
          >
            <span
              className="block h-full origin-left bg-accent transition-transform duration-glide ease-out motion-reduce:transition-none"
              style={{ transform: `scaleX(${part / 100})` }}
            />
          </span>
        </>
      )}
    </span>
  );
}
