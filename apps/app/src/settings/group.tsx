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

export type Voice = "eyebrow" | "sub"

const VOICES: Readonly<Record<Voice, { readonly name: string; readonly note: string }>> = {
  eyebrow: { name: "text-eyebrow uppercase text-faint", note: "text-fact font-medium text-faint" },
  sub: { name: "text-meta font-semibold text-muted", note: "text-meta font-medium text-muted" },
}

export function Eyebrow({ level, voice, id, name, note, press }: { readonly level: "h2" | "h3" | "h4"; readonly voice: Voice; readonly id: string; readonly name: ReactNode; readonly note: string | null; readonly press: ReactNode }) {
  const Heading = level
  return (
    <div className="flex min-w-0 items-baseline gap-3">
      <Heading id={id} className={cx("m-0 min-w-0 flex-1 break-words", VOICES[voice].name)}>
        {name}
      </Heading>
      {note === null ? null : (
        <p data-heading-note="" className={cx("m-0 flex-none", VOICES[voice].note)}>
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
    <section aria-labelledby={id} className={GROUP}>
      <Eyebrow level={level} voice="sub" id={id} name={name} note={note} press={null} />
      <SettingsCard>{children}</SettingsCard>
    </section>
  )
}
