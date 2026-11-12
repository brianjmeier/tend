import { realTimers } from "../../../packages/protocol/src/timers"
import { browserRendererIO, createRendererRoot } from "../../../packages/renderer/src/platform/renderer-io"

import {
  createTauriNativeAppearancePort,
  createTauriDirectorySuggestionsPort,
  createTauriExternalLinkPort,
  createTauriMachineFileLinkPort,
  createTauriBoardZoomPort,
  createTauriPageCapturePort,
  createTauriGoogleCloudAuthenticationPort,
} from "./adapters/capabilities"
import { TendApp } from "../../../packages/renderer/src/app/App"
import { GardenApp, HOME_OPENING } from "../../../packages/renderer/src/app/GardenApp"
import { OPENS_ON_HOME } from "../../../packages/renderer/src/app/shell-switch"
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
import { installScreenMark } from "../../../packages/kit/src/screen"
import { installBoardZoomPort } from "../../../packages/renderer/src/boards/use-board-zoom"
import { installPageCapturePort } from "../../../packages/renderer/src/boards/page-capture"
import { installUpdatesPort } from "../../../packages/renderer/src/platform/updates"
import { createTauriUpdatesPort, tauriUpdateDependencies } from "./adapters/updates"
import { invoke } from "@tauri-apps/api/core"
import { installAskNotifierPort } from "../../../packages/renderer/src/platform/ask-notifier"
import { createTauriAskNotifierPort } from "./adapters/ask-notifier"
import { callProcedure, createTauriTendClient } from "./tauri-client"

const rootElement = document.querySelector("#root")

if (rootElement === null) {
  throw new Error("Tend UI root is missing")
}

document.documentElement.dataset.shell = "tauri"
if (OPENS_ON_HOME) document.body.dataset.gardenShell = ""
installScreenMark()

const detachedSubject = detachedSubjectFromSearch(window.location.search)

const fileStore = await createTauriBoardStorePort()
installBoardStorePort(
  detachedSubject === undefined
    ? fileStore
    : { read: fileStore.read, write: () => {} },
)
applyRememberedAppearance()

installDetachedWindowPort(createTauriDetachedWindowPort())

installExternalLinkPort(createTauriExternalLinkPort())
installMachineFileLinkPort(createTauriMachineFileLinkPort())
installUpdatesPort(createTauriUpdatesPort(tauriUpdateDependencies(async line => {
  await callProcedure(invoke, "updates.report", { line }, realTimers)
})))

installAskNotifierPort(createTauriAskNotifierPort(invoke))
installBoardZoomPort(createTauriBoardZoomPort())
installPageCapturePort(createTauriPageCapturePort())

const mainWindowVisibility = createTauriMainWindowVisibilityPort()

const stationShell = () =>
  detachedSubject?.kind === "boards" ? (
    <DetachedBoardWindow
      client={createTauriTendClient(undefined, { timers: realTimers, mintInvocationId: () => crypto.randomUUID() })}
      windowId={detachedSubject.id}
    />
  ) : (
    <TendApp
      client={createTauriTendClient(undefined, { timers: realTimers, mintInvocationId: () => crypto.randomUUID() })}
      nativeAppearance={createTauriNativeAppearancePort()}
      mainWindowVisibility={mainWindowVisibility}
      directorySuggestions={createTauriDirectorySuggestionsPort()}
      {...(detachedSubject === undefined ? { googleCloudAuthentication: createTauriGoogleCloudAuthenticationPort() } : { detached: detachedSubject })}
    />
  )

createRendererRoot(rootElement, browserRendererIO()).render(
  OPENS_ON_HOME ? (
    <GardenApp client={createTauriTendClient(undefined, { timers: realTimers, mintInvocationId: () => crypto.randomUUID() })} opening={HOME_OPENING} />
  ) : (
    stationShell()
  ),
)
