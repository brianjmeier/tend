import type { Shell } from "../shell-bridge"
import { PHONE_SHELL } from "./start"

export const DEV_PHONE_QUERY = "phone"

const isDevServer = (): boolean => (import.meta as ImportMeta & { readonly env?: { readonly DEV?: boolean } }).env?.DEV === true

export const devPhoneShell = (search: string): Shell | null => {
  const asked = new URLSearchParams(search)
  if (!isDevServer() || !asked.has(DEV_PHONE_QUERY)) return null
  let link = asked.get("link")
  return {
    invoke: async (command) => {
      if (command === "shell_kind") return PHONE_SHELL
      if (command !== "opened_link") throw new Error(`${command} is not allowed in the phone app`)
      const taken = link
      link = null
      return taken
    },
    lines: () => ({ id: 0, channel: null }),
  }
}
