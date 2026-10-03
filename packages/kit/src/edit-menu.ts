
import { useSyncExternalStore } from "react"

export type EditMenuItem = {
  readonly id: string
  readonly title: string
  readonly run: () => void
  readonly disabled?: boolean
}

export interface EditMenuHost {
  offer(items: readonly EditMenuItem[]): void
  withdraw(): void
}

let host: EditMenuHost | null = null
const listeners = new Set<() => void>()

export const installEditMenu = (next: EditMenuHost | null): (() => void) => {
  const before = host
  host = next
  for (const listener of listeners) listener()
  return () => {
    if (host !== next) return
    host = before
    for (const listener of listeners) listener()
  }
}

export const editMenuHost = (): EditMenuHost | null => host

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useEditMenu = (): EditMenuHost | null => useSyncExternalStore(subscribe, editMenuHost, () => null)
