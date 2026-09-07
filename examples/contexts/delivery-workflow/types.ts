import type { ContextLoadReceipt, ContextProps } from "tend"

export type ChildClaim = {
  key: string
  brief: string
  originSessionId: string | null
  displayName: string
  sessionId?: string
  status: "pending" | "spawned"
  result?: string
}
export type SetupPolicy = { model: { provider: string; modelId: string }; instructions: string }
export type SetupRequest = {
  requestId: string
  sessionId: string
  policy: SetupPolicy
  status: "requested" | "configured" | "failed"
  acceptance: "unknown" | "accepted"
  error?: string
}
export type DeliveryState = {
  arrivals?: Array<{ sessionId: string }>
  setups?: SetupRequest[]
  ready?: ContextLoadReceipt
  sourceFingerprints?: Array<{ requestId: string; fingerprint: string }>
  ownedSourceFingerprint?: string
  children: ChildClaim[]
}
/** Optional presentation supplied by this example, never interpreted by Tend. */
export type DeliveryDraw = {
  contextId: string
  arrivals?: Array<{ sessionId: string }>
  setups?: SetupRequest[]
  admission?: { mode: "running" | "paused"; generation: number }
  source: { directory: string; retained: boolean } | null
  activationReceipt: ContextLoadReceipt | null
  children: ChildClaim[]
  sessions: ContextProps["sessions"]
}
