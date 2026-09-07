import { useCallback, useSyncExternalStore } from "react"
import type { TendSettings } from "../../../protocol/src/client"

/** A saved preference can follow the OS; a rendered palette is always concrete. */
export type TendAppearancePreference = TendSettings["appearance"]
export type TendAppearance = Exclude<TendAppearancePreference, "system">

/** The native window is told the preference, never the resolved face: an
 *  explicit choice pins the shell's appearance, and System releases that pin
 *  so the shell — and the media query this file reads — follow the OS again. */
export interface NativeAppearancePort {
  readonly apply: (preference: TendAppearancePreference) => Promise<void>
}

export const resolveAppearance = (
  preference: TendAppearancePreference,
  systemDark: boolean,
): TendAppearance => preference === "system" ? (systemDark ? "dark" : "light") : preference

const systemQuery = () => typeof window === "undefined"
  ? undefined
  : window.matchMedia?.("(prefers-color-scheme: dark)")
const systemDark = () => systemQuery()?.matches ?? false
const serverDark = () => false

/** Only System observes OS changes; changing preference or unmounting releases it. */
export const useResolvedAppearance = (preference: TendAppearancePreference): TendAppearance => {
  const subscribe = useCallback((changed: () => void) => {
    if (preference !== "system") return () => {}
    const query = systemQuery()
    query?.addEventListener("change", changed)
    return () => query?.removeEventListener("change", changed)
  }, [preference])
  const dark = useSyncExternalStore(subscribe, systemDark, serverDark)
  return resolveAppearance(preference, dark)
}
