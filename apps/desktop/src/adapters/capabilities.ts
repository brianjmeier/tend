import { invoke } from "@tauri-apps/api/core"
import { getCurrentWindow } from "@tauri-apps/api/window"

import type { ExternalLinkPort } from "../../../../packages/renderer/src/platform/external-links"
import type { MachineFileLinkPort } from "../../../../packages/renderer/src/platform/machine-file-links"
import type { NativeAppearancePort } from "../../../../packages/renderer/src/platform/appearance"
import type { DirectorySuggestionsPort } from "../../../../packages/renderer/src/platform/directory-suggestions"
import type { BoardZoomPort } from "../../../../packages/renderer/src/boards/use-board-zoom"

export const createTauriExternalLinkPort = (): ExternalLinkPort => ({
  open: (href) => invoke<void>("native_open_external", { url: href }),
})

export const createTauriMachineFileLinkPort = (): MachineFileLinkPort => ({
  open: (target) => invoke<void>("native_open_machine_file", { target }),
})

export const createTauriNativeAppearancePort = (): NativeAppearancePort => ({
  apply: (appearance) => getCurrentWindow().setTheme(appearance),
})

export const createTauriDirectorySuggestionsPort =
  (): DirectorySuggestionsPort => ({
    suggest: (prefix) =>
      invoke<string[]>("native_directory_suggestions", { prefix }),
  })

export const createTauriBoardZoomPort = (): BoardZoomPort => ({
  apply: (factor) => invoke("native_set_zoom", { factor }),
})
