import type { ReactNode } from "react"

import { cx, Icon, type IconName } from "./icons"
import { Loader } from "./loader"
import { Press } from "./primitives"

export const STANDING_LOOK = "border-b border-line bg-paper-deep px-3 text-ui text-ink in-data-[window-strip]:rounded-card in-data-[window-strip]:border in-data-[window-strip]:bg-card"

export type BannerPress = { readonly label: string; readonly icon: IconName; readonly onPress: () => void }

export function Banner({ children, press }: { readonly children: ReactNode; readonly press: BannerPress }) {
  return (
    <div role="alert" className={cx(STANDING_LOOK, "py-[6px]")}>
      <div className="flex min-h-6 items-center gap-[10px]">
        <span className="inline-flex text-red">
          <Icon name="x" size={14} />
        </span>
        <span className="flex-1">{children}</span>
        <Press kind="quiet" icon={press.icon} onClick={press.onPress}>
          {press.label}
        </Press>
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
    <div role={tone === "lost" ? "alert" : "status"} title={title ?? undefined} aria-busy={busy} className={cx(STANDING_LOOK, "py-[6px]")}>
      <div className="flex min-h-6 items-center gap-[10px]">
        <span className={tone === "lost" ? "inline-flex text-red" : "inline-flex text-amber"}>
          <StandingGlyph tone={tone} busy={busy} />
        </span>
        <span className="flex-1">{children}</span>
        {presses.map((press) => (
          <Press key={press.label} kind="quiet" icon={press.icon} onClick={press.onPress}>
            {press.label}
          </Press>
        ))}
      </div>
    </div>
  )
}
