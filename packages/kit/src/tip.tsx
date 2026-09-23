import { Tooltip } from "@base-ui/react/tooltip"
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactElement,
} from "react"

import { useTimers } from "./clock"

/** How long the pointer rests before a tip stands, ms. */
export const TIP_DELAY_MS = 400

/** The delay the tips under it wait: the product's, unless a harness
 *  stands another over the tree. The wait runs on the kit's timers
 *  (`clock.ts`), so a test steps it by hand, and a pointer that moves
 *  starts it over; a delay of none stands the tip as the pointer arrives,
 *  with no timer at all. */
export const TipDelayContext = createContext<number>(TIP_DELAY_MS)

/** The tooltip library's own reason for a hover-driven open: the one that
 *  waits the delay. A focus or an imperative open stands at once, as the
 *  library itself would have it. */
const HOVER = "trigger-hover"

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
  const timers = useTimers()
  const [open, setOpen] = useState(false)
  /* The delay in flight, if any. It is a rest delay, as the library's
     own was: the tip stands once the pointer has been still on the
     trigger for the delay, so a pointer that keeps moving restarts it
     (`onMouseMove`, below) and no tip stands under a hand still crossing
     the control. The library reports every pointer leave, open or not,
     so a pointer that leaves before the delay disarms it and no tip
     stands on nothing. A press before the delay disarms it too: the
     library cancels its own pending open on the trigger's press without
     reporting it, so the Tip hears the press itself and no tip stands
     over what the press opened. */
  const armed = useRef<unknown>(undefined)
  const disarm = () => {
    if (armed.current === undefined) return
    timers.clearTimeout(armed.current)
    armed.current = undefined
  }
  const arm = () => {
    armed.current = timers.setTimeout(() => {
      armed.current = undefined
      setOpen(true)
    }, delay)
  }
  useEffect(() => disarm, [timers])
  const onOpenChange = (next: boolean, details: Tooltip.Root.ChangeEventDetails) => {
    disarm()
    if (!next) {
      setOpen(false)
      return
    }
    if (details.reason !== HOVER || delay <= 0) {
      setOpen(true)
      return
    }
    arm()
  }
  /* A move while the delay runs starts it over: the rest is measured
     from the last real movement, as the library measures its own. A
     move too small to be a hand's (a repaint's jitter) is under the
     library's same threshold and leaves the delay running. */
  const onMouseMove = (event: MouseEvent) => {
    if (armed.current === undefined) return
    if (event.movementX ** 2 + event.movementY ** 2 < 2) return
    disarm()
    arm()
  }
  return (
    <Tooltip.Root open={open} onOpenChange={onOpenChange}>
      {/* With no delay of its own the library reports the pointer's entry
          at once, not its rest: the rest is the Tip's own wait, restarted
          on each move, and the press that would have cancelled the
          library's delay is heard here too. */}
      <Tooltip.Trigger
        render={children}
        delay={0}
        onMouseMove={onMouseMove}
        onPointerDown={disarm}
        onClick={disarm}
      />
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
