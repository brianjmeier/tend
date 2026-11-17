import type { Client, Refused, Waits } from "../../../../packages/client/src/index"
import type { Answer, TendyId } from "../../../../packages/protocol/src/index"
import { noticeOf } from "../outcome"

export const RESTORE_REFUSED = "Tend could not restore this."

const spoken = (why: string, fallback: string): string => (why.length > 0 ? why : fallback)

export const noticeOr = (called: Answer | Refused | Waits, fallback: string): string | null => {
  const why = noticeOf(called)
  return why === null ? null : spoken(why, fallback)
}

export const restoreTendy = async (client: Client, tendy: TendyId): Promise<string | null> => noticeOr(await client.call("tendies.restore", { tendy }), RESTORE_REFUSED)
