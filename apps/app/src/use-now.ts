import { useEffect, useState } from "react"

import type { Clock } from "../../../packages/world/src/index"
import type { Every } from "./conversation/transcript"

export const NOW_EVERY_MS = 60_000

export const useNow = (clock: Clock, every: Every): number => {
  const [now, setNow] = useState(() => clock.now())
  useEffect(() => every(NOW_EVERY_MS, () => setNow(clock.now())), [clock, every])
  return now
}
