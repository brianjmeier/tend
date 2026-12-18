import { mergeProps } from "@base-ui/react/merge-props"
import { Tooltip } from "@base-ui/react/tooltip"
import { useEffect, useRef, useState, type HTMLAttributes, type MouseEvent, type ReactElement } from "react"

import { cx } from "./icons"
import { Kbd } from "./primitives"
import { useTimers } from "./timers"

export { TimersContext } from "./timers"

export const TIP_DELAY_MS = 400

export const HOVER = "trigger-hover"

export type TipSide = "top" | "right"

export const TIP_CARD = "max-w-[min(320px,calc(100vw-16px))] whitespace-normal rounded-menu bg-card text-ink shadow-pop [overflow-wrap:anywhere]"

type Given = Omit<HTMLAttributes<HTMLElement>, "children">

type Said = { readonly text: string; readonly detail: string | null; readonly keys: string | null }

export function Tip({ text, detail, keys, children, ...given }: Said & { readonly children: ReactElement } & Given) {
  return (
    <TipAt text={text} detail={detail} keys={keys} side="top" {...given}>
      {children}
    </TipAt>
  )
}

export type HoverDelay = { readonly arm: () => void; readonly disarm: () => void; readonly onMouseMove: (event: MouseEvent) => void }

export function useHoverDelay(elapsed: () => void): HoverDelay {
  const timers = useTimers()
  const armed = useRef<unknown>(null)
  const then = useRef(elapsed)
  then.current = elapsed
  const disarm = () => {
    if (armed.current === null) return
    timers.clearTimeout(armed.current)
    armed.current = null
  }
  const arm = () => {
    disarm()
    armed.current = timers.setTimeout(() => {
      armed.current = null
      then.current()
    }, TIP_DELAY_MS)
  }
  useEffect(() => disarm, [timers])
  const onMouseMove = (event: MouseEvent) => {
    if (armed.current === null) return
    if (event.movementX ** 2 + event.movementY ** 2 < 2) return
    arm()
  }
  return { arm, disarm, onMouseMove }
}

export function TipAt({ text, detail, keys, side, children, ...given }: Said & { readonly side: TipSide; readonly children: ReactElement } & Given) {
  const [open, setOpen] = useState(false)
  const [closing, setClosing] = useState(false)
  const { arm, disarm, onMouseMove } = useHoverDelay(() => setOpen(true))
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
  return (
    <Tooltip.Root open={open} onOpenChange={onOpenChange} onOpenChangeComplete={() => setClosing(false)}>
      <Tooltip.Trigger render={children} delay={0} {...mergeProps<"button">(given, { onMouseMove, onPointerDown: disarm, onClick: disarm })} />
      {open || closing ? (
        <Tooltip.Portal>
          <Tooltip.Positioner side={side} sideOffset={6} collisionPadding={8} className="z-[var(--z-menu)]">
            <Tooltip.Popup role="tooltip" className={cx(TIP_CARD, "px-2 py-1 text-fact")}>
              {detail === null ? text : (
                <>
                  <span className="block">{text}</span>
                  <span data-tip-detail="" className="mt-[2px] block text-muted">{detail}</span>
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
