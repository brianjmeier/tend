import type { ReactNode } from "react"

import { Icon, type IconName } from "./icons"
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
