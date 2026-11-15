import { isRefused, type Client, type Refused } from "../../../../packages/client/src/index"
import type { Answer, TendyId } from "../../../../packages/protocol/src/index"

export const RESTORE_REFUSED = "Tend could not restore this."

const spoken = (why: string, fallback: string): string => (why.length > 0 ? why : fallback)

export const refusalOf = (answer: Answer | Refused, fallback: string): string | null => {
  if (isRefused(answer)) return spoken(answer.why, fallback)
  if (answer.kind === "refused") return spoken(answer.refusal.why, fallback)
  if (answer.kind === "queued") return `It waits for ${answer.condition.waitsFor}.`
  return null
}

export const restoreTendy = async (client: Client, tendy: TendyId): Promise<string | null> => refusalOf(await client.call("tendies.restore", { tendy }), RESTORE_REFUSED)
