import { Channel, invoke } from "@tauri-apps/api/core"

import type { Heard, Shell } from "../../app/src/shell-bridge"

const SHELL_MARK = "__TAURI_INTERNALS__"

export const shellIn = (scope: object): Shell | null =>
  SHELL_MARK in scope
    ? {
        invoke: (command, args) => invoke(command, args),
        lines: (heard) => {
          const channel = new Channel<Heard>()
          channel.onmessage = heard
          return { id: channel.id, channel }
        },
      }
    : null
