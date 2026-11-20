import { Channel, invoke } from "@tauri-apps/api/core"
import { listen } from "@tauri-apps/api/event"

import type { Heard, Shell } from "../../app/src/shell-bridge"
import type { ShellCommands } from "../../app/src/updates/updates"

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

export const shellCommandsIn = (scope: object): ShellCommands | null =>
  SHELL_MARK in scope
    ? {
        invoke: (command, args) => invoke(command, args),
        listen: (event, heard) => listen<unknown>(event, (message) => heard(message.payload)),
      }
    : null
