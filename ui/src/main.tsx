import { createRoot } from "react-dom/client"

import { TendApp } from "./App"
import { createTauriNativeAppearancePort } from "./appearance"
import {
  applyRememberedAppearance,
  installBoardStorePort,
} from "./board-preferences"
import { createTauriBoardStorePort } from "./board-store"
import {
  detachedSubjectFromSearch,
  installDetachedWindowPort,
} from "./own-window"
import { createTauriDetachedWindowPort } from "./own-window-shell"
import { DetachedBoardWindow } from "./DetachedBoardWindow"
import { createTauriDirectorySuggestionsPort } from "./directory-suggestions"
import {
  createTauriExternalLinkPort,
  installExternalLinkPort,
} from "./external-links"
import {
  createTauriMachineFileLinkPort,
  installMachineFileLinkPort,
} from "./machine-file-links"
import { createTauriMainWindowVisibilityPort } from "./main-window-visibility"
import { createTauriTendClient } from "./tauri-client"
import { installScreenMark } from "./screen"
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
installScreenMark()

// What this window is: the main window, or one carried out of it — a
// context alone, a worker's board alone — told so by its own URL.
const detachedSubject = detachedSubjectFromSearch(window.location.search)

// The board as it was left — tabs, stage, zoom, the ramp — lives in a file
// the shell keeps; it is read before the first frame so the first paint is
// already the remembered one. The settings the shell answers with still
// decide the ramp, a breath later. A detached window reads the same file
// for its ramp and zoom but never writes it: the tabs and the stage are
// the main window's to remember.
const fileStore = await createTauriBoardStorePort()
installBoardStorePort(
  detachedSubject === undefined
    ? fileStore
    : { read: fileStore.read, write: () => {} },
)
applyRememberedAppearance()

// Windows of their own: the shell opens them and says when they close.
installDetachedWindowPort(createTauriDetachedWindowPort())

// The board's one door out. A webview swallows a new-window navigation, so
// every link that leaves Tend goes through the shell — installed once, here,
// rather than lent to each region.
installExternalLinkPort(createTauriExternalLinkPort())
installMachineFileLinkPort(createTauriMachineFileLinkPort())

// ⌘+ / ⌘− / ⌘0: the shell's own page zoom, installed the same way. The
// browser harness installs nothing and keeps the browser's native zoom.
installBoardZoomPort(createTauriBoardZoomPort())

// The visibility port the App's attachment windows read.
const mainWindowVisibility = createTauriMainWindowVisibilityPort()

createRoot(rootElement).render(
  detachedSubject?.kind === "boards" ? (
    <DetachedBoardWindow
      client={createTauriTendClient()}
      windowId={detachedSubject.id}
    />
  ) : (
    <TendApp
      client={createTauriTendClient()}
      nativeAppearance={createTauriNativeAppearancePort()}
      mainWindowVisibility={mainWindowVisibility}
      directorySuggestions={createTauriDirectorySuggestionsPort()}
      {...(detachedSubject === undefined ? {} : { detached: detachedSubject })}
    />
  ),
)
