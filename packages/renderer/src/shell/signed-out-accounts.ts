import { useEffect, useState } from "react"

import type { AgentPolicyListing } from "../../../protocol/src/agents-wire"
import type { Clock } from "../../../protocol/src/clock"
import { SIGNED_OUT_WINDOW } from "../../../tend/src/handle"

export const SIGNED_OUT_READ_MS = 30_000

export const hasSignedOutAccount = (listing: AgentPolicyListing): boolean =>
  listing.hosts.some((host) => host.accounts.some((account) => account.exhausted?.window === SIGNED_OUT_WINDOW))

export const useSignedOutAccount = (
  read: () => Promise<AgentPolicyListing>,
  refreshKey: string,
  connected: boolean,
  timers: Pick<Clock, "setTimeout" | "clearTimeout">,
): boolean => {
  const [signedOut, setSignedOut] = useState(false)
  useEffect(() => {
    if (!connected) return
    let stopped = false
    let next: unknown = null
    const tick = (): void => {
      read().then((listing) => { if (!stopped) setSignedOut(hasSignedOutAccount(listing)) }, () => {})
      next = timers.setTimeout(tick, SIGNED_OUT_READ_MS)
    }
    tick()
    return () => {
      stopped = true
      timers.clearTimeout(next)
    }
  }, [read, refreshKey, connected, timers])
  return signedOut
}
