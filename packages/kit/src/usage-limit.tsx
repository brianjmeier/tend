import { SIGNED_OUT_WINDOW, type UsageLimit } from "../../tend/src/handle"
import { untilOf } from "./age"
import { Chip } from "./primitives"

const resetWordsOf = (limit: UsageLimit, now: number): string => {
  const wait = untilOf(limit.resetsAt, now)
  if (wait === "") return ""
  return ` · resets in ${wait}`
}

export const usageLimitWordsOf = (limit: UsageLimit, now: number): string => {
  if (limit.window === SIGNED_OUT_WINDOW) return "Signed out"
  const window = limit.window.replaceAll("_", "-")
  if (limit.exhausted) return `${window} limit reached${resetWordsOf(limit, now)}`
  if (limit.utilization === undefined) return ""
  return `${window} limit ${Math.round(limit.utilization * 100)}% used`
}

export type UsageReading = { readonly limit: UsageLimit; readonly now: number }

export function UsageLimitMark({ usage }: { readonly usage: UsageReading | null }) {
  if (usage === null) return null
  const { limit, now } = usage
  const words = usageLimitWordsOf(limit, now)
  if (words === "") return null
  if (limit.exhausted) return <Chip tone="amber" mono={false} title={limit.detail} data-usage-limit="exhausted">{words}</Chip>
  return <span title={limit.detail} data-usage-limit="warning">{words}</span>
}
