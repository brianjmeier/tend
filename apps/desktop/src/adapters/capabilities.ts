import { invoke } from "@tauri-apps/api/core"
import { getCurrentWindow } from "@tauri-apps/api/window"

import type { ExternalLinkPort } from "../../../../packages/renderer/src/platform/external-links"
import type { MachineFileLinkPort } from "../../../../packages/renderer/src/platform/machine-file-links"
import type { NativeAppearancePort, TendAppearance } from "../../../../packages/renderer/src/platform/appearance"
import type { DirectorySuggestionsPort } from "../../../../packages/renderer/src/platform/directory-suggestions"
import type { BoardZoomPort } from "../../../../packages/renderer/src/boards/use-board-zoom"
import type { PageCapturePort } from "../../../../packages/renderer/src/boards/page-capture"
import type { PageCaptureShot } from "../../../../packages/protocol/src/page-capture-wire"
import type { GoogleCloudAuthenticationPort } from "../../../../packages/renderer/src/platform/google-cloud-authentication"

export const createTauriGoogleCloudAuthenticationPort = (): GoogleCloudAuthenticationPort => ({
  login: () => invoke<void>("native_google_cloud_login"),
})

export const createTauriExternalLinkPort = (): ExternalLinkPort => ({
  open: (href) => invoke<void>("native_open_external", { url: href }),
})

export const createTauriMachineFileLinkPort = (): MachineFileLinkPort => ({
  open: (target) => invoke<void>("native_open_machine_file", { target }),
})

type TauriAppearanceDependencies = {
  readonly setTheme: (theme: TendAppearance | null) => Promise<void>
}

export const createTauriNativeAppearancePort = (
  dependencies: TauriAppearanceDependencies = {
    setTheme: (theme) => getCurrentWindow().setTheme(theme),
  },
): NativeAppearancePort => ({
  apply: (preference) =>
    dependencies.setTheme(preference === "system" ? null : preference),
})

export const createTauriDirectorySuggestionsPort =
  (): DirectorySuggestionsPort => ({
    suggest: (prefix) =>
      invoke<string[]>("native_directory_suggestions", { prefix }),
  })

export const createTauriBoardZoomPort = (): BoardZoomPort => ({
  apply: (factor) => invoke("native_set_zoom", { factor }),
})

export const createTauriPageCapturePort = (): PageCapturePort => ({
  capture: (rect) => invoke<PageCaptureShot>("native_capture_page", { rect }),
})
