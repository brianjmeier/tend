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

export const TIP_DELAY_MS = 400

export const TipDelayContext = createContext<number>(TIP_DELAY_MS)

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
  const onMouseMove = (event: MouseEvent) => {
    if (armed.current === undefined) return
    if (event.movementX ** 2 + event.movementY ** 2 < 2) return
    disarm()
    arm()
  }
  return (
    <Tooltip.Root open={open} onOpenChange={onOpenChange}>
      {


}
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
