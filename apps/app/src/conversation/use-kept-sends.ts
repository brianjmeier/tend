import { useEffect, useRef, useState } from "react"

import type { Place } from "../shell/tabs"
import { broughtBack, keepSends, keptSendsIn, type Change, type Sends } from "./outgoing"

export const useKeptSends = (place: Place, sends: Sends, change: (change: Change) => void): void => {
  const [back] = useState(() => keptSendsIn(place).filter((one) => !sends.some((send) => send.id === one.id)))
  const whole = useRef(back.length === 0)

  useEffect(() => {
    if (back.length > 0) change(broughtBack(back))
  }, [])

  useEffect(() => {
    whole.current ||= back.every((one) => sends.some((send) => send.id === one.id))
    if (whole.current) keepSends(place, sends)
  }, [sends])
}
