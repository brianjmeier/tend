import type { Read } from "./written"

export const ASK_SEEN = ["open", "not open", "not readable"] as const

export type AskSeen = (typeof ASK_SEEN)[number]

export const WAITS = ["him", "ready", "closed", "unreadable", "keeper"] as const

export type Waits = (typeof WAITS)[number]

export const waitsOn = (read: Read, ask: AskSeen): Waits => {
  throw new Error(`waitsOn is not built: ${read.kind} ${ask}`)
}
