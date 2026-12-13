import { Popover } from "@base-ui/react/popover"
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from "react"

import { useOpener } from "./use-overlay-focus"

export type DropdownFrom = { readonly kind: "press"; readonly press: ReactElement } | { readonly kind: "opener" }

export const fromOpener: DropdownFrom = { kind: "opener" }

export const fromPress = (press: ReactElement): DropdownFrom => ({ kind: "press", press })

const WENT_ELSEWHERE: ReadonlySet<string> = new Set(["outside-press", "focus-out"])

const useFocusBackOnClose = (open: boolean, back: () => HTMLElement | null): ((wentElsewhere: boolean) => void) => {
  const elsewhere = useRef(false)
  const wasOpen = useRef(open)
  const backNow = useRef(back)
  backNow.current = back
  const giveBack = (): void => {
    const target = backNow.current()
    if (wasOpen.current && !elsewhere.current && target !== null && target.isConnected) target.focus()
  }
  useEffect(() => {
    if (!open) giveBack()
    wasOpen.current = open
    elsewhere.current = false
  }, [open])
  useEffect(() => giveBack, [])
  return (wentElsewhere) => {
    elsewhere.current = wentElsewhere
  }
}

export function Dropdown({ from, open, onOpenChange, children }: { readonly from: DropdownFrom; readonly open: boolean; readonly onOpenChange: (open: boolean) => void; readonly children: (settled: boolean) => ReactNode }) {
  const opener = useOpener()
  const [settled, setSettled] = useState(false)
  const pressed = useRef<HTMLButtonElement | null>(null)
  const left = useFocusBackOnClose(open, () => (from.kind === "press" ? pressed.current : opener))
  return (
    <Popover.Root
      open={open}
      modal={false}
      onOpenChange={(next, change) => {
        if (!next) left(WENT_ELSEWHERE.has(change.reason))
        onOpenChange(next)
      }}
      onOpenChangeComplete={setSettled}
    >
      {from.kind === "press" ? <Popover.Trigger ref={pressed} render={from.press} /> : null}
      <Popover.Portal>
        <Popover.Positioner anchor={from.kind === "opener" ? opener : undefined} side="bottom" align="start" sideOffset={4} collisionPadding={8} collisionAvoidance={{ side: "flip", align: "shift" }} className="z-[var(--z-menu)]">
          {open ? children(settled) : null}
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
