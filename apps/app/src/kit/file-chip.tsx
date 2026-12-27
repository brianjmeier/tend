import type { ReactNode } from "react";

import { Icon, type IconName } from "./icons";

export function FileChip({
  icon,
  label,
  children,
}: {
  readonly icon: IconName;
  readonly label: string;
  readonly children: ReactNode;
}) {
  return (
    <span
      data-file-chip=""
      aria-label={label}
      title={label}
      className="inline-flex h-[22px] min-w-0 max-w-full items-center gap-1 rounded-chip border border-line bg-card px-[6px] text-meta text-muted"
    >
      <Icon name={icon} size={11} />
      <span className="truncate">{children}</span>
    </span>
  );
}
