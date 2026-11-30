import { struct, text, union, whole, type Decoder } from "../../protocol/src/index"
import type { Bridge, Bridged, Ended, Route } from "./bridge"

export const HOT = {
  call: "tend:call",
  called: "tend:called",
  stream: "tend:stream",
  line: "tend:line",
  ended: "tend:ended",
  stop: "tend:stream-stop",
  gone: "vite:ws:disconnect",
} as const

export type HotLink = {
  readonly send: (event: string, data: unknown) => void
  readonly on: (event: string, heard: (data: unknown) => void) => void
}

export type CallFrame = { readonly id: number; readonly name: string; readonly body: string }

export type StreamFrame = { readonly id: number; readonly route: Route }

export type StopFrame = { readonly id: number }

export const callFrame: Decoder<CallFrame> = struct<CallFrame>({ id: whole, name: text, body: text })

export const streamFrame: Decoder<StreamFrame> = struct<StreamFrame>({ id: whole, route: union<Route>({ data: {}, live: { ask: text } }) })

export const stopFrame: Decoder<StopFrame> = struct<StopFrame>({ id: whole })

export const hotBridge = (link: HotLink): Bridge => ({
  call: () => new Promise<Bridged>(() => link),
  stream: () => new Promise<Ended>(() => link),
})
