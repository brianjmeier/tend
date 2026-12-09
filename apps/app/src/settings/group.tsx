import { useId, type ReactNode } from "react"

import { cx } from "../kit/icons"

export const GROUP = "flex min-w-0 flex-col gap-1.5"

export const GROUPS = "flex min-w-0 flex-col gap-[18px]"

export function SettingsCard({ children }: { readonly children: ReactNode }) {
  return (
    <div data-settings-card="" className="min-w-0 overflow-hidden rounded-card border border-line bg-card rows-inset">
      <div className="-mb-px">{children}</div>
    </div>
  )
}

const LOOKS = { h2: "text-eyebrow uppercase text-faint", h3: "text-meta font-semibold text-muted", h4: "text-eyebrow uppercase text-faint" } as const

export function Eyebrow({ level, id, name, note }: { readonly level: keyof typeof LOOKS; readonly id: string; readonly name: ReactNode; readonly note: string | null }) {
  const Heading = level
  return (
    <div className="flex min-w-0 items-baseline gap-3">
      <Heading id={id} className={cx("m-0 min-w-0 flex-1 break-words", LOOKS[level])}>
        {name}
      </Heading>
      {note === null ? null : (
        <p data-heading-note="" className="m-0 flex-none text-meta font-medium text-muted">
          {note}
        </p>
      )}
    </div>
  )
}

export function CardDivider({ name }: { readonly name: string }) {
  return (
    <p data-card-divider="" className="m-0 break-words pt-3 pb-1 text-eyebrow uppercase text-faint row-inset">
      {name}
    </p>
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
