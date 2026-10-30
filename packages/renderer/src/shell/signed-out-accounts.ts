import { useEffect, useState } from "react"

import type { AgentPolicyListing } from "../../../protocol/src/agents-wire"
import { SIGNED_OUT_WINDOW } from "../../../tend/src/handle"

export const hasSignedOutAccount = (listing: AgentPolicyListing): boolean =>
  listing.hosts.some((host) => host.accounts.some((account) => account.exhausted?.window === SIGNED_OUT_WINDOW))

/** Whether any account is signed out, read again whenever `refreshKey`
 *  changes: a sign-out raises a sign-in question and a sign-in closes it,
 *  so the open questions' key is the signal. */
export const useSignedOutAccount = (
  read: () => Promise<AgentPolicyListing>,
  refreshKey: string,
  connected: boolean,
): boolean => {
  const [signedOut, setSignedOut] = useState(false)
  useEffect(() => {
    if (!connected) return
    let stopped = false
    read().then((listing) => { if (!stopped) setSignedOut(hasSignedOutAccount(listing)) }, () => {})
    return () => {
      stopped = true
    }
  }, [read, refreshKey, connected])
  return signedOut
}
