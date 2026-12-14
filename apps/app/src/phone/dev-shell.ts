import { isRecord } from "../../../../packages/protocol/src/decode"
import { PHONE_SURFACE } from "./surface"
import type { Shell } from "../shell-bridge"
import { PHONE_SHELL } from "./start"

export const DEV_PHONE_QUERY = "phone"

export const devPhoneShell = (search: string, devServer: boolean): Shell | null => {
  const asked = new URLSearchParams(search)
  if (!devServer || !asked.has(DEV_PHONE_QUERY)) return null
  let link = asked.get("link")
  return {
    invoke: async (command, args) => {
      if (command === PHONE_SURFACE && isRecord(args.request) && args.request.kind === "clear") return {}
      if (command === "shell_kind") return PHONE_SHELL
      if (command !== "opened_link") throw new Error(`${command} is not allowed in the phone app`)
      const taken = link
      link = null
      return taken
    },
    lines: () => ({ id: 0, channel: null }),
  }
}
