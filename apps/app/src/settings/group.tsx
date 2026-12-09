import { useId, type ReactNode } from "react"

export const GROUP = "flex min-w-0 flex-col gap-3"

export const GROUPS = "flex min-w-0 flex-col gap-6"

export function SettingsCard({ children }: { readonly children: ReactNode }) {
  return (
    <div data-settings-card="" className="min-w-0 overflow-hidden rounded-card border border-line bg-card px-3.5 shadow-card">
      <div className="-mb-px">{children}</div>
    </div>
  )
}

export function GroupHeading({ id, children }: { readonly id: string; readonly children: ReactNode }) {
  return (
    <h3 id={id} className="m-0 flex items-baseline gap-2 text-row-title font-semibold text-ink">
      {children}
    </h3>
  )
}

export function Group({ name, children }: { readonly name: string; readonly children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className={GROUP}>
      <GroupHeading id={id}>{name}</GroupHeading>
      <SettingsCard>{children}</SettingsCard>
    </section>
  )
}
