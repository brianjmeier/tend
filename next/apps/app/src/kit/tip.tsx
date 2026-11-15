import { Tooltip } from "@base-ui/react/tooltip"
import { createContext, useContext, useEffect, useRef, useState, type MouseEvent, type ReactElement } from "react"

import type { Clock } from "../../../../packages/world/src/index"

export type Timers = Pick<Clock, "now" | "setTimeout" | "clearTimeout">

export const TimersContext = createContext<Timers | null>(null)

export const useTimers = (): Timers => {
  const timers = useContext(TimersContext)
  if (timers === null) throw new Error("The app's timers are handed in at its root.")
  return timers
}

export const TIP_DELAY_MS = 400

const HOVER = "trigger-hover"

export function Tip({ text, children }: { readonly text: string; readonly children: ReactElement }) {
  const timers = useTimers()
  const [open, setOpen] = useState(false)
  const armed = useRef<unknown>(null)
  const disarm = () => {
    if (armed.current === null) return
    timers.clearTimeout(armed.current)
    armed.current = null
  }
  const arm = () => {
    armed.current = timers.setTimeout(() => {
      armed.current = null
      setOpen(true)
    }, TIP_DELAY_MS)
  }
  useEffect(() => disarm, [timers])
  const onOpenChange = (next: boolean, details: Tooltip.Root.ChangeEventDetails) => {
    disarm()
    if (!next) {
      setOpen(false)
      return
    }
    if (details.reason !== HOVER) {
      setOpen(true)
      return
    }
    arm()
  }
  const onMouseMove = (event: MouseEvent) => {
    if (armed.current === null) return
    if (event.movementX ** 2 + event.movementY ** 2 < 2) return
    disarm()
    arm()
  }
  return (
    <Tooltip.Root open={open} onOpenChange={onOpenChange}>
      <Tooltip.Trigger render={children} delay={0} onMouseMove={onMouseMove} onPointerDown={disarm} onClick={disarm} />
      <Tooltip.Portal>
        <Tooltip.Positioner side="top" sideOffset={6} className="z-[var(--z-menu)]">
          <Tooltip.Popup role="tooltip" className="rounded-chip bg-ink px-2 py-1 text-fact text-paper shadow-pop">
            {text}
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  )
}
