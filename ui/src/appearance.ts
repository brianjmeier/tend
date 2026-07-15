import { getCurrentWindow } from "@tauri-apps/api/window"

import type { TendSettings } from "./client"

export type TendAppearance = TendSettings["appearance"]

export interface NativeAppearancePort {
  readonly apply: (appearance: TendAppearance) => Promise<void>
}

export const createTauriNativeAppearancePort = (): NativeAppearancePort => ({
  apply: (appearance) => getCurrentWindow().setTheme(appearance),
})
