import { useEffect, useSyncExternalStore } from "react"

import type { UpdatesPort } from "./updates"

type Shown = { count: number; readonly listeners: Set<() => void> }

const byPort = new WeakMap<UpdatesPort, Shown>()

const shownFor = (port: UpdatesPort): Shown => {
  const held = byPort.get(port)
  if (held !== undefined) return held
  const fresh: Shown = { count: 0, listeners: new Set() }
  byPort.set(port, fresh)
  return fresh
}

const told = (shown: Shown): void => shown.listeners.forEach((listener) => listener())

export const useShowingInSettings = (port: UpdatesPort): void =>
  useEffect(() => {
    const shown = shownFor(port)
    shown.count += 1
    told(shown)
    return () => {
      shown.count -= 1
      told(shown)
    }
  }, [port])

export const useIsShownInSettings = (port: UpdatesPort): boolean =>
  useSyncExternalStore(
    (changed) => {
      const shown = shownFor(port)
      shown.listeners.add(changed)
      return () => void shown.listeners.delete(changed)
    },
    () => shownFor(port).count > 0,
  )
