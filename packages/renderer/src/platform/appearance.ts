import { useCallback, useSyncExternalStore } from "react"
import type { TendSettings } from "../../../protocol/src/client"

export type TendAppearancePreference = TendSettings["appearance"]
export type TendAppearance = Exclude<TendAppearancePreference, "system">

export interface NativeAppearancePort {
  readonly apply: (preference: TendAppearancePreference) => Promise<void>
}

export const resolveAppearance = (
  preference: TendAppearancePreference,
  systemDark: boolean,
): TendAppearance => preference === "system" ? (systemDark ? "dark" : "light") : preference

export type SystemAppearanceQuery = () => MediaQueryList | undefined
const windowSystemQuery: SystemAppearanceQuery = () => typeof window === "undefined"
  ? undefined
  : window.matchMedia?.("(prefers-color-scheme: dark)")
const serverDark = () => false

export const useResolvedAppearance = (
  preference: TendAppearancePreference,
  systemQuery: SystemAppearanceQuery = windowSystemQuery,
): TendAppearance => {
  const subscribe = useCallback((changed: () => void) => {
    if (preference !== "system") return () => {}
    const query = systemQuery()
    query?.addEventListener("change", changed)
    return () => query?.removeEventListener("change", changed)
  }, [preference, systemQuery])
  const systemDark = useCallback(() => systemQuery()?.matches ?? false, [systemQuery])
  const dark = useSyncExternalStore(subscribe, systemDark, serverDark)
  return resolveAppearance(preference, dark)
}
