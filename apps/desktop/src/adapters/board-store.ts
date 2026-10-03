import { invoke as tauriInvoke } from "@tauri-apps/api/core"

import { legacyStoredDocument, type BoardStorePort } from "../../../../packages/renderer/src/boards/board-preferences"

export type BoardStoreInvoke = {
  (command: "native_preferences_read"): Promise<string | null>
  (command: "native_preferences_write", args: { document: string }): Promise<void>
}

const invokeFromTauri: BoardStoreInvoke = (
  command: string,
  args?: Record<string, unknown>,
) => tauriInvoke(command, args) as Promise<never>

export const createTauriBoardStorePort = async (
  invoke: BoardStoreInvoke = invokeFromTauri,
  legacy: () => string | null = legacyStoredDocument,
): Promise<BoardStorePort> => {
  let document: string | null
  try {
    document = await invoke("native_preferences_read")
  } catch {
    document = null
  }
  let pending: Promise<void> = Promise.resolve()
  const offer = (next: string): void => {
    pending = pending
      .then(() => invoke("native_preferences_write", { document: next }))
      .catch(() => {})
  }
  if (document === null) {
    const remembered = legacy()
    if (remembered !== null) {
      document = remembered
      offer(remembered)
    }
  }
  return {
    read: () => document,
    write: (next) => {
      document = next
      offer(next)
    },
  }
}
