import type { ReactNode } from "react";

import { cx, Icon, type IconName } from "./icons";

export type ChipTone = "plain" | "failed";

export function FileChip({
  icon,
  tone,
  label,
  children,
}: {
  readonly icon: IconName;
  readonly tone: ChipTone;
  readonly label: string;
  readonly children: ReactNode;
}) {
  return (
    <span
      data-file-chip={tone}
      aria-label={label}
      title={label}
      className={cx(
        "inline-flex h-[22px] min-w-0 max-w-full items-center gap-1 rounded-chip border bg-card px-[6px] text-meta",
        tone === "failed" ? "border-red text-red" : "border-line text-muted",
      )}
    >
      <Icon name={icon} size={11} />
      <span className="truncate">{children}</span>
    </span>
  );
}
