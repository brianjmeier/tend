/**
 * The board document on disk.
 *
 * The shell keeps the board-preferences document as a file in the app's own
 * data directory, next to the daemon's socket — a place nothing evicts,
 * unlike WebKit's storage, which is the webview's to keep or to lose. The
 * port is read once, before the first frame, so the first paint already
 * stands in the remembered appearance and the remembered tabs; every later
 * write lands on the in-memory copy first and is offered to the file in
 * order, one write after the other, so a burst of edits can never rename
 * past each other on the way to disk.
 *
 * The first launch with the file finds it empty and the browser's storage
 * holding the document a previous Tend left there: that document is taken
 * once and written to the file. The browser's copy is left alone.
 */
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
  /* Writes queue behind one another; a refused write is forgotten for the
     next launch, never for this one — the snapshot already stands. */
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
