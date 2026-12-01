import type { ReactNode } from "react"

import { Icon, type IconName } from "./icons"
import { Loader } from "./loader"
import { pressClass } from "./primitives"

export type BannerPress = { readonly label: string; readonly icon: IconName; readonly onPress: () => void }

export function Banner({ children, press }: { readonly children: ReactNode; readonly press: BannerPress }) {
  return (
    <div role="alert" className="border-b border-line bg-paper-deep px-3 py-[6px] text-ui text-ink">
      <div className="flex min-h-6 items-center gap-[10px]">
        <span className="inline-flex text-red">
          <Icon name="x" size={14} />
        </span>
        <span className="flex-1">{children}</span>
        <button type="button" className={pressClass("quiet")} onClick={press.onPress}>
          <Icon name={press.icon} size={14} />
          {press.label}
        </button>
      </div>
    </div>
  )
}

export type StandingTone = "warn" | "lost"

function StandingGlyph({ tone, busy }: { readonly tone: StandingTone; readonly busy: boolean }) {
  if (tone === "lost") return <Icon name="x" size={14} />
  return busy ? <Loader /> : <Icon name="clock" size={14} />
}

export function StandingBanner({ tone, busy, title, presses, children }: { readonly tone: StandingTone; readonly busy: boolean; readonly title: string | null; readonly presses: readonly BannerPress[]; readonly children: ReactNode }) {
  return (
    <div role={tone === "lost" ? "alert" : "status"} title={title ?? undefined} aria-busy={busy} className="border-b border-line bg-paper-deep px-3 py-[6px] text-ui text-ink">
      <div className="flex min-h-6 items-center gap-[10px]">
        <span className={tone === "lost" ? "inline-flex text-red" : "inline-flex text-amber"}>
          <StandingGlyph tone={tone} busy={busy} />
        </span>
        <span className="flex-1">{children}</span>
        {presses.map((press) => (
          <button key={press.label} type="button" className={pressClass("quiet")} onClick={press.onPress}>
            <Icon name={press.icon} size={14} />
            {press.label}
          </button>
        ))}
      </div>
    </div>
  )
}
