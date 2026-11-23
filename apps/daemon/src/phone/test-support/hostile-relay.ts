import { decodeChunk, encodeChunk, encodeRouteControl, parseRouteControl, type RouteControl } from "../../../../../packages/protocol/src/relay"
import type { FakeLines, FarEnd } from "../../../../../packages/world/src/fake"

export type PipeClosed = { readonly id: number; readonly code: number; readonly reason: string }

export type HostileRelay = {
  readonly address: string
  dialled(): boolean
  tell(control: RouteControl): void
  challenge(nonce: string): void
  hello(): void
  open(id: number): void
  chunk(id: number, data: Uint8Array): void
  close(code: number, reason: string): void
  claims(): number
  closed(): readonly PipeClosed[]
  admitted(): readonly number[]
  acked(id: number): number
  toPipe(id: number): readonly Uint8Array[]
}

export const NONCE = "A".repeat(43)

export const hostileRelay = (lines: FakeLines, address: string): HostileRelay => {
  const http = new URL(address)
  const dialed = `${http.protocol === "https:" ? "wss:" : "ws:"}//${http.host}`
  let far: FarEnd | null = null
  let claims = 0
  const closed: PipeClosed[] = []
  const admitted: number[] = []
  const acks = new Map<number, number>()
  const sent = new Map<number, Uint8Array[]>()
  lines.answer(dialed, (_url, end) => {
    far = end
    return {
      text: (message) => {
        const control = parseRouteControl(message)
        if (control?.t === "claim") claims += 1
        if (control?.t === "pipe-close") closed.push({ id: control.id, code: control.code, reason: control.reason })
        if (control?.t === "pipe-admitted") admitted.push(control.id)
        if (control?.t === "pipe-ack") acks.set(control.id, (acks.get(control.id) ?? 0) + control.bytes)
      },
      bytes: (message) => {
        const chunk = decodeChunk(message)
        if (chunk === null) return
        sent.set(chunk.id, [...(sent.get(chunk.id) ?? []), chunk.data.slice()])
      },
      closed: () => {
        far = null
      },
    }
  })
  const tell = (control: RouteControl): void => far?.send(encodeRouteControl(control))
  return {
    address,
    dialled: () => far !== null,
    tell,
    challenge: (nonce) => tell({ t: "challenge", nonce }),
    hello: () => tell({ t: "hello", origin: http.origin, base: "/r/hostile" }),
    open: (id) => tell({ t: "pipe-open", id }),
    chunk: (id, data) => far?.send(encodeChunk(id, data)),
    close: (code, reason) => far?.close(code, reason),
    claims: () => claims,
    closed: () => [...closed],
    admitted: () => [...admitted],
    acked: (id) => acks.get(id) ?? 0,
    toPipe: (id) => [...(sent.get(id) ?? [])],
  }
}
