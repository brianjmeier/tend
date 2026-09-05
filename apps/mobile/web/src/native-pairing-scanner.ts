import type { PairingScanner } from "../../../../packages/renderer/src/platform/pairing-scanner"

export const nativePairingScanner = (): PairingScanner | undefined => {
  const invoke = (globalThis as { __TAURI__?: { core?: { invoke?: (command: string) => Promise<unknown> } } }).__TAURI__?.core?.invoke
  return typeof invoke === "function" ? async () => {
    try { await invoke("plugin:pairing|open_scanner") }
    catch (error) {
      console.error("[Tend camera] Native handoff failed:", error)
      throw error
    }
  } : undefined
}
