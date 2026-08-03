import { listen } from "@tauri-apps/api/event"
import { getCurrentWindow } from "@tauri-apps/api/window"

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
