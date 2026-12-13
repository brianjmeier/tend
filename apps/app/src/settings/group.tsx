import { useId, type ReactNode } from "react"

export const GROUP = "flex min-w-0 flex-col gap-1.5"

export const GROUPS = "flex min-w-0 flex-col gap-[18px]"

export function SettingsCard({ children }: { readonly children: ReactNode }) {
  return (
    <div data-settings-card="" className="min-w-0 overflow-hidden rounded-card border border-line bg-card rows-inset">
      <div className="-mb-px">{children}</div>
    </div>
  )
}

export function Eyebrow({ level, id, name, note, press }: { readonly level: "h2" | "h3" | "h4"; readonly id: string; readonly name: ReactNode; readonly note: string | null; readonly press: ReactNode }) {
  const Heading = level
  return (
    <div className="flex min-w-0 items-baseline gap-3">
      <Heading id={id} className={"m-0 min-w-0 flex-1 break-words text-eyebrow uppercase text-faint"}>
        {name}
      </Heading>
      {note === null ? null : (
        <p data-heading-note="" className={"m-0 flex-none text-fact font-medium text-faint"}>
          {note}
        </p>
      )}
      {press === null ? null : <span className="-my-1.25 flex flex-none self-start">{press}</span>}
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

export function Group({ level, name, note, children }: { readonly level: "h3" | "h4"; readonly name: string; readonly note: string | null; readonly children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} data-settings-block="" className={GROUP}>
      <Eyebrow level={level} id={id} name={name} note={note} press={null} />
      <SettingsCard>{children}</SettingsCard>
    </section>
  )
}
