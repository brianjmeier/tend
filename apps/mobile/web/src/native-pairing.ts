import type { PairingScanner } from "../../../../packages/renderer/src/platform/pairing-scanner"

const nativeInvoke = () =>
  (globalThis as { __TAURI__?: { core?: { invoke?: (command: string, args?: Record<string, unknown>) => Promise<unknown> } } }).__TAURI__?.core?.invoke

export const nativePairingCode = (): ((code: string) => Promise<void>) | undefined => {
  const invoke = nativeInvoke()
  return typeof invoke === "function" ? async initialCode => {
    await invoke("plugin:pairing|open_code", { initialCode })
  } : undefined
}

export const nativePairingScanner = (): PairingScanner | undefined => {
  const invoke = nativeInvoke()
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
