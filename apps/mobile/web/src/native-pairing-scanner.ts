import type { PairingScanner } from "../../../../packages/renderer/src/platform/pairing-scanner"

export const nativePairingScanner = (): PairingScanner | undefined => {
  const invoke = (globalThis as { __TAURI__?: { core?: { invoke?: (command: string, args?: Record<string, unknown>) => Promise<unknown> } } }).__TAURI__?.core?.invoke
  return typeof invoke === "function" ? async (initialCode = "") => {
    try {
      const appearance = document.documentElement.dataset.appearance === "dark" ? "dark" : "light"
      await invoke("plugin:pairing|open_scanner", { initialCode, appearance })
    }
    catch (error) {
      console.error("[Tend camera] Native handoff failed:", error)
      throw error
    }
  } : undefined
}
