import { useId, type ReactNode } from "react"

export const GROUP = "flex min-w-0 flex-col gap-3"

export const GROUPS = "flex min-w-0 flex-col gap-6"

export function SettingsCard({ children }: { readonly children: ReactNode }) {
  return (
    <div data-settings-card="" className="min-w-0 overflow-hidden rounded-card border border-line bg-card rows-inset">
      <div className="-mb-px">{children}</div>
    </div>
  )
}

export function Eyebrow({ level, id, name, note }: { readonly level: "h2" | "h3"; readonly id: string; readonly name: ReactNode; readonly note: string | null }) {
  const Heading = level
  return (
    <div className="flex min-w-0 items-baseline gap-3">
      <Heading id={id} className="m-0 min-w-0 flex-1 break-words text-eyebrow uppercase text-faint">
        {name}
      </Heading>
      {note === null ? null : (
        <p data-heading-note="" className="m-0 flex-none text-fact font-medium text-faint">
          {note}
        </p>
      )}
    </div>
  )
}

export function Group({ name, note, children }: { readonly name: string; readonly note: string | null; readonly children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className={GROUP}>
      <Eyebrow level="h3" id={id} name={name} note={note} />
      <SettingsCard>{children}</SettingsCard>
    </section>
  )
}
