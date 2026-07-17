import { listen } from "@tauri-apps/api/event"
import { getCurrentWindow } from "@tauri-apps/api/window"

import type { TendClientVisibility } from "./tauri-client"

export const MAIN_WINDOW_VISIBILITY_EVENT =
  "tend://main-window-visibility"

export interface MainWindowVisibilityPort {
  readonly subscribe: (
    listener: (visible: boolean) => void,
  ) => Promise<() => void>
  readonly getVisible: () => Promise<boolean>
}

type TauriVisibilityDependencies = {
  readonly listen: (
    eventName: string,
    listener: (event: { readonly payload: unknown }) => void,
  ) => Promise<() => void>
  readonly isVisible: () => Promise<boolean>
}

const isVisibilityPayload = (
  payload: unknown,
): payload is { readonly visible: boolean } =>
  typeof payload === "object" &&
  payload !== null &&
  "visible" in payload &&
  typeof payload.visible === "boolean"

export const createTauriMainWindowVisibilityPort = (
  dependencies: TauriVisibilityDependencies = {
    listen: (eventName, listener) => listen(eventName, listener),
    isVisible: () => getCurrentWindow().isVisible(),
  },
): MainWindowVisibilityPort => ({
  subscribe: (listener) =>
    dependencies.listen(MAIN_WINDOW_VISIBILITY_EVENT, (event) => {
      if (isVisibilityPayload(event.payload)) listener(event.payload.visible)
    }),
  getVisible: dependencies.isVisible,
})

// Synchronous visibility view for the Tend client's steady-state remote-home
// recovery loop. Mirrors the App's async `MainWindowVisibilityPort` (same event
// listener + startup query) into a cached boolean the loop can read cheaply.
// Defaults to visible until the first event or query resolves.
export const createTauriClientVisibility = (
  port: MainWindowVisibilityPort = createTauriMainWindowVisibilityPort(),
): TendClientVisibility => {
  let visible = true
  let eventRevision = 0
  let started = false
  const listeners = new Set<(visible: boolean) => void>()
  const emit = (next: boolean) => {
    visible = next
    for (const listener of listeners) listener(next)
  }
  const start = () => {
    if (started) return
    started = true
    void (async () => {
      try {
        await port.subscribe((next) => {
          eventRevision += 1
          emit(next)
        })
        const queryRevision = eventRevision
        const queried = await port.getVisible()
        // Never let the startup query clobber a newer native event.
        if (eventRevision === queryRevision) emit(queried)
      } catch {
        // A missing native seam leaves the client safely visible.
      }
    })()
  }
  return {
    subscribe: (listener) => {
      start()
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    isVisible: () => visible,
  }
}
