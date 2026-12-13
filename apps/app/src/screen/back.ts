import { useEffect, useRef } from "react"

export const useTouchBack = (active: boolean, depth: number, onBack: () => void): void => {
  const held = useRef(0)
  const latest = useRef(onBack)
  latest.current = onBack

  useEffect(() => {
    if (!active) {
      held.current = 0
      return
    }
    while (held.current < depth) {
      held.current += 1
      window.history.pushState({ tend: "back", depth: held.current }, "")
    }
    if (depth === 0) held.current = 0
  }, [active, depth])

  useEffect(() => {
    if (!active) return
    const popped = (): void => {
      if (held.current <= 0) return
      held.current -= 1
      latest.current()
    }
    window.addEventListener("popstate", popped)
    return () => window.removeEventListener("popstate", popped)
  }, [active])
}
