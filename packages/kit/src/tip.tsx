import { Tooltip } from "@base-ui/react/tooltip"
import type { ReactElement } from "react"

export function Tip({
  text,
  children,
  side = "top",
}: {
  readonly text: string
  readonly children: ReactElement
  readonly side?: "top" | "bottom" | "left" | "right"
}) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger render={children} delay={400} />
      <Tooltip.Portal>
        <Tooltip.Positioner side={side} sideOffset={6} className="z-[var(--z-menu)]">
          <Tooltip.Popup
            role="tooltip"
            className="rounded-chip bg-ink px-2 py-1 text-fact text-paper shadow-pop"
          >
            {text}
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  )
}
