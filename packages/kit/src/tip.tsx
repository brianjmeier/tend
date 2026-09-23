import { Tooltip } from "@base-ui/react/tooltip"
import { createContext, useContext, type ReactElement } from "react"

/** How long the pointer rests before a tip stands, ms. */
export const TIP_DELAY_MS = 400

/** The delay the tips under it wait: the product's, unless a harness
 *  stands another over the tree. The wait itself is the tooltip library's
 *  own timer, which no clock of the kit's reaches — so what a test injects
 *  is the delay, and one test proves the default on the real clock. */
export const TipDelayContext = createContext<number>(TIP_DELAY_MS)

export function Tip({
  text,
  children,
  side = "top",
}: {
  readonly text: string
  readonly children: ReactElement
  readonly side?: "top" | "bottom" | "left" | "right"
}) {
  const delay = useContext(TipDelayContext)
  return (
    <Tooltip.Root>
      <Tooltip.Trigger render={children} delay={delay} />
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
