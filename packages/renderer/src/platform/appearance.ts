import type { TendSettings } from "../../../protocol/src/client"

export type TendAppearance = TendSettings["appearance"]

export interface NativeAppearancePort {
  readonly apply: (appearance: TendAppearance) => Promise<void>
}
