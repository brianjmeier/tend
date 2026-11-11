import { useEffect, useRef } from "react"

import { useTimers } from "../../../kit/src/clock"
import { Toast, TOAST_MS } from "../../../kit/src/overlays"
import { refusalForPerson } from "../../../protocol/src/machine-deadline"

export function RefusalToast({ refusal, onGone }: { readonly refusal: string | undefined; readonly onGone: () => void }) {
  const timers = useTimers()
  const gone = useRef(onGone)
  gone.current = onGone
  useEffect(() => {
    if (refusal === undefined) return
    const expiry = timers.setTimeout(() => gone.current(), TOAST_MS)
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") gone.current()
    }
    window.addEventListener("keydown", closeOnEscape)
    return () => {
      timers.clearTimeout(expiry)
      window.removeEventListener("keydown", closeOnEscape)
    }
  }, [refusal, timers])
  if (refusal === undefined) return null
  return (
    <div data-board-refusal="" className="flex flex-none justify-center border-t border-line bg-surface py-1.5">
      <Toast key={refusal} rest standsMs={TOAST_MS} onPress={onGone}>{refusalForPerson(refusal)}</Toast>
    </div>
  )
}
