import { mergeProps } from "@base-ui/react/merge-props"
import { Tooltip } from "@base-ui/react/tooltip"
import { useEffect, useRef, useState, type HTMLAttributes, type MouseEvent, type ReactElement } from "react"

import { Kbd } from "./primitives"
import { useTimers } from "./timers"

export { TimersContext } from "./timers"

export const TIP_DELAY_MS = 400

const HOVER = "trigger-hover"

export type TipSide = "top" | "right"

type Given = Omit<HTMLAttributes<HTMLElement>, "children">

type Said = { readonly text: string; readonly detail: string | null; readonly keys: string | null }

export function Tip({ text, detail, keys, children, ...given }: Said & { readonly children: ReactElement } & Given) {
  return (
    <TipAt text={text} detail={detail} keys={keys} side="top" {...given}>
      {children}
    </TipAt>
  )
}

export function TipAt({ text, detail, keys, side, children, ...given }: Said & { readonly side: TipSide; readonly children: ReactElement } & Given) {
  const timers = useTimers()
  const [open, setOpen] = useState(false)
  const [closing, setClosing] = useState(false)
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
      if (open) setClosing(true)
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
    <Tooltip.Root open={open} onOpenChange={onOpenChange} onOpenChangeComplete={() => setClosing(false)}>
      <Tooltip.Trigger render={children} delay={0} {...mergeProps<"button">(given, { onMouseMove, onPointerDown: disarm, onClick: disarm })} />
      {open || closing ? (
        <Tooltip.Portal>
          <Tooltip.Positioner side={side} sideOffset={6} collisionPadding={8} className="z-[var(--z-menu)]">
            <Tooltip.Popup role="tooltip" className="max-w-[min(320px,calc(100vw-16px))] whitespace-normal rounded-chip bg-ink px-2 py-1 text-fact text-paper shadow-pop [overflow-wrap:anywhere]">
              {detail === null ? text : (
                <>
                  <span className="block">{text}</span>
                  <span data-tip-detail="" className="mt-[2px] block font-mono opacity-65">{detail}</span>
                </>
              )}
              {keys === null ? null : (
                <span data-tip-keys="" className="ml-1.5 inline-flex align-middle">
                  <Kbd>{keys}</Kbd>
                </span>
              )}
            </Tooltip.Popup>
          </Tooltip.Positioner>
        </Tooltip.Portal>
      ) : null}
    </Tooltip.Root>
  )
}
