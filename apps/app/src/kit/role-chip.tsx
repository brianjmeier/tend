import type { Palette } from "../../../../packages/view/src/index";
import { cx } from "./icons";

const CHIP: Readonly<
  Record<Palette, { readonly chip: string; readonly scarf: string }>
> = {
  "role-1": {
    chip: "bg-role-1-wash text-role-1-text",
    scarf: "bg-role-1-mark",
  },
  "role-2": {
    chip: "bg-role-2-wash text-role-2-text",
    scarf: "bg-role-2-mark",
  },
  "role-3": {
    chip: "bg-role-3-wash text-role-3-text",
    scarf: "bg-role-3-mark",
  },
  "role-4": {
    chip: "bg-role-4-wash text-role-4-text",
    scarf: "bg-role-4-mark",
  },
  "role-5": {
    chip: "bg-role-5-wash text-role-5-text",
    scarf: "bg-role-5-mark",
  },
  "role-6": {
    chip: "bg-role-6-wash text-role-6-text",
    scarf: "bg-role-6-scarf",
  },
  home: { chip: "bg-home-wash text-home-text", scarf: "bg-home-mark" },
  unlisted: {
    chip: "border border-line bg-card text-muted",
    scarf: "bg-faint",
  },
};

export function RoleChip({
  role,
  palette,
}: {
  readonly role: string | null;
  readonly palette: Palette;
}) {
  if (role === null) return null;
  return (
    <span
      data-role-chip={palette}
      className={cx(
        "inline-flex h-[18px] flex-none items-center gap-[5px] whitespace-nowrap rounded-chip px-[6px] text-fact font-medium",
        CHIP[palette].chip,
      )}
    >
      <span
        data-scarf=""
        aria-hidden="true"
        className={cx("size-2 flex-none rounded-full", CHIP[palette].scarf)}
      />
      {role}
    </span>
  );
}
