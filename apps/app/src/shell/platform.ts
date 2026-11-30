import { createContext, useContext } from "react"

import type { Platform } from "./keys"

export const PlatformContext = createContext<Platform | null>(null)

export const usePlatform = (): Platform => {
  const platform = useContext(PlatformContext)
  if (platform === null) throw new Error("The platform is handed in at the app's root.")
  return platform
}
