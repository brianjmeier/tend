import type { SessionPeerRef } from "./handle"

export const REF_OUT_OF_REACH = "ref-out-of-reach" as const

/** A peers read named a ref its caller may not ask for: an agent that does
 *  not carry it, or station code none of whose sessions carry it and to which
 *  no listed session points it. */
export class RefOutOfReach extends Error {
  readonly code = REF_OUT_OF_REACH
  constructor(readonly ref: SessionPeerRef, message: string) {
    super(message)
    this.name = "RefOutOfReach"
  }
}

export const isRefOutOfReach = (error: unknown): error is RefOutOfReach =>
  error instanceof Error && (error as { code?: unknown }).code === REF_OUT_OF_REACH
