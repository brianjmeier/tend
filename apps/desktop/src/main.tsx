import { realTimers } from "../../../packages/protocol/src/timers"
import { browserRendererIO, createRendererRoot } from "../../../packages/renderer/src/platform/renderer-io"

import {
  createTauriNativeAppearancePort,
  createTauriDirectorySuggestionsPort,
  createTauriExternalLinkPort,
  createTauriMachineFileLinkPort,
  createTauriBoardZoomPort,
} from "./adapters/capabilities"
import { TendApp } from "../../../packages/renderer/src/app/App"
import {
  applyRememberedAppearance,
  installBoardStorePort,
} from "../../../packages/renderer/src/boards/board-preferences"
import { createTauriBoardStorePort } from "./adapters/board-store"
import {
  detachedSubjectFromSearch,
  installDetachedWindowPort,
} from "../../../packages/renderer/src/boards/own-window"
import { createTauriDetachedWindowPort } from "./adapters/own-window-shell"
import { DetachedBoardWindow } from "../../../packages/renderer/src/app/DetachedBoardWindow"
import { installExternalLinkPort } from "../../../packages/renderer/src/platform/external-links"
import { installMachineFileLinkPort } from "../../../packages/renderer/src/platform/machine-file-links"
import { createTauriMainWindowVisibilityPort } from "./adapters/main-window-visibility"
import { createTauriTendClient } from "./tauri-client"
import { installScreenMark } from "../../../packages/kit/src/screen"
import { installBoardZoomPort } from "../../../packages/renderer/src/boards/use-board-zoom"
import { installUpdatesPort } from "../../../packages/renderer/src/platform/updates"
import { createTauriUpdatesPort } from "./adapters/updates"

const rootElement = document.querySelector("#root")

if (rootElement === null) {
  throw new Error("Tend UI root is missing")
}

// The overlay title bar insets macOS traffic lights into the app bar. Only
// this Tauri entry marks the shell; the browser harness keeps native chrome.
document.documentElement.dataset.shell = "tauri"
installScreenMark()

// What this window is: the main window, or one carried out of it — a
// station alone, a worker's board alone — told so by its own URL.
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
installUpdatesPort(createTauriUpdatesPort())

// ⌘+ / ⌘− / ⌘0: the shell's own page zoom, installed the same way. The
// browser harness installs nothing and keeps the browser's native zoom.
installBoardZoomPort(createTauriBoardZoomPort())

// The visibility port the App's attachment windows read.
const mainWindowVisibility = createTauriMainWindowVisibilityPort()

createRendererRoot(rootElement, browserRendererIO()).render(
  detachedSubject?.kind === "boards" ? (
    <DetachedBoardWindow
      client={createTauriTendClient(undefined, { timers: realTimers })}
      windowId={detachedSubject.id}
    />
  ) : (
    <TendApp
      client={createTauriTendClient(undefined, { timers: realTimers })}
      nativeAppearance={createTauriNativeAppearancePort()}
      mainWindowVisibility={mainWindowVisibility}
      directorySuggestions={createTauriDirectorySuggestionsPort()}
      {...(detachedSubject === undefined ? {} : { detached: detachedSubject })}
    />
  ),
)
