import type { SealSocket } from "../phone/seal-client"

export type SealedSocketSide = {
  listeners: Record<string, Array<(event?: unknown) => void>>
  socket: SealSocket & { readyState: number }
  sent: Uint8Array[]
}

export const sealedSocketPair = (): { phone: SealedSocketSide; home: SealedSocketSide } => {
  const make = (): SealedSocketSide => {
    const listeners: Record<string, Array<(event?: unknown) => void>> = {}
    const side: SealedSocketSide = {
      listeners,
      sent: [],
      socket: {
        binaryType: "arraybuffer",
        readyState: 1,
        send: (data) => {
          if (typeof data === "string") return
          side.sent.push(data)
          const other = side === a ? b : a
          queueMicrotask(() => {
            if (other.socket.readyState !== 1) return
            for (const listener of other.listeners.message ?? []) listener({ data: data.slice() })
          })
        },
        close: (code = 1000, reason = "") => {
          for (const each of [a, b]) {
            if (each.socket.readyState !== 1) continue
            each.socket.readyState = 3
            queueMicrotask(() => {
              for (const listener of each.listeners.close ?? []) listener({ code, reason })
            })
          }
        },
        addEventListener: (type, listener) => {
          ;(listeners[type] ??= []).push(listener as (event?: unknown) => void)
        },
      },
    }
    return side
  }
  const a = make()
  const b = make()
  return { phone: a, home: b }
}
