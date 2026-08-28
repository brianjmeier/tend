import { createRoot } from "react-dom/client"

import { TendApp } from "./App"
import { createTauriNativeAppearancePort } from "./appearance"
import {
  applyRememberedAppearance,
  installBoardStorePort,
} from "./board-preferences"
import { createTauriBoardStorePort } from "./board-store"
import { createTauriDirectorySuggestionsPort } from "./directory-suggestions"
import {
  createTauriExternalLinkPort,
  installExternalLinkPort,
} from "./external-links"
import { createTauriMainWindowVisibilityPort } from "./main-window-visibility"
import { createTauriTendClient } from "./tauri-client"
import {
  createTauriBoardZoomPort,
  installBoardZoomPort,
} from "./use-board-zoom"

const rootElement = document.querySelector("#root")

if (rootElement === null) {
  throw new Error("Tend UI root is missing")
}

// The overlay title bar insets macOS traffic lights into the app bar. Only
// this Tauri entry marks the shell; the browser harness keeps native chrome.
document.documentElement.dataset.shell = "tauri"

// The board as it was left — tabs, stage, zoom, the ramp — lives in a file
// the shell keeps; it is read before the first frame so the first paint is
// already the remembered one. The settings the shell answers with still
// decide the ramp, a breath later.
installBoardStorePort(await createTauriBoardStorePort())
applyRememberedAppearance()

// The board's one door out. A webview swallows a new-window navigation, so
// every link that leaves Tend goes through the shell — installed once, here,
// rather than lent to each region.
installExternalLinkPort(createTauriExternalLinkPort())

// ⌘+ / ⌘− / ⌘0: the shell's own page zoom, installed the same way. The
// browser harness installs nothing and keeps the browser's native zoom.
installBoardZoomPort(createTauriBoardZoomPort())

// The visibility port the App's attachment windows read.
const mainWindowVisibility = createTauriMainWindowVisibilityPort()

createRoot(rootElement).render(
  <TendApp
    client={createTauriTendClient()}
    nativeAppearance={createTauriNativeAppearancePort()}
    mainWindowVisibility={mainWindowVisibility}
    directorySuggestions={createTauriDirectorySuggestionsPort()}
  />,
)
