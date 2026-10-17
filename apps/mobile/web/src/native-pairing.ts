import type { PairingScanner } from "../../../../packages/renderer/src/platform/pairing-scanner"

export type NativeInvoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>

export const nativeInvoke = (host: object): NativeInvoke | undefined => {
  const invoke = (host as { __TAURI__?: { core?: { invoke?: unknown } } }).__TAURI__?.core?.invoke
  return typeof invoke === "function" ? invoke as NativeInvoke : undefined
}

export const nativePairingScanner = (): PairingScanner | undefined => {
  const invoke = nativeInvoke(globalThis)
  return invoke !== undefined ? async (initialCode = "") => {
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
