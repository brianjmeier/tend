import { speakably } from "../../../../packages/protocol/src/errors"
import type { AppUpdates } from "./update-status"

export const APP_UPDATE_SOCKET = "update-check.sock"

export type AppFetch = (url: string, init: RequestInit & { readonly unix: string }) => Promise<Response>

export const createAppUpdates = (socket: string, appFetch: AppFetch): AppUpdates => {
  const ask = async (method: "GET" | "POST", path: string): Promise<unknown> => {
    let response: Response
    try {
      response = await appFetch(`http://tend.local${path}`, { method, unix: socket })
    } catch {
      return null
    }
    if (response.ok) return response.json()
    const words = (await response.text()).trim()
    if (response.status === 409 && words.length > 0) speakably(words)
    if (response.status === 404) speakably("This Tend app takes no install requests; install from the Mac app.")
    throw new Error(`The Tend app answered ${response.status} to ${path}.`)
  }
  return {
    state: () => ask("GET", "/native/update-state"),
    install: token => ask("POST", `/native/update-install/${encodeURIComponent(token)}`),
    switchNow: () => ask("POST", "/native/update-switch"),
  }
}
