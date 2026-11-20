import type { Palette } from "../../../../packages/view/src/index"

export function RoleChip({ role, palette }: { readonly role: string; readonly palette: Palette }) {
  return (
    <span
      data-role-chip={palette}
      className="inline-flex h-[18px] flex-none items-center whitespace-nowrap rounded-chip px-[6px] text-fact font-medium"
      style={{ color: `var(--color-${palette}-text)`, background: `var(--color-${palette}-wash)` }}
    >
      {role}
    </span>
  )
}
