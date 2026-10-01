import type { Tend } from "tend"

import type { DoubleSignal } from "./claims"

type MailReader = Pick<Tend["sessions"], "messages">

/** A claimed signal was handed to the double only if Day's authored message
 * is durably in that session's mailbox: the one sent under the claim's id as
 * its requestId. Back uses this after an uncertain send. */
export const claimMailWasSent = async (sessions: MailReader, dayId: string, doubleId: string, claim: DoubleSignal): Promise<boolean> => {
  let afterRevision = 0
  for (;;) {
    const page = await sessions.messages({ id: doubleId, afterRevision, limit: 32 })
    if (page.messages.some((message) => message.from.kind === "station" && message.from.stationId === dayId && message.requestId === claim.id)) return true
    if (page.messages.length < 32) return false
    if (page.nextRevision <= afterRevision) throw new Error("The double's mailbox did not advance during recovery.")
    afterRevision = page.nextRevision
  }
}
