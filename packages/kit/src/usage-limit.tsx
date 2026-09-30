import type { UsageLimit } from "../../tend/src/handle"
import { untilOf } from "./age"
import { Chip } from "./primitives"

const windowWordOf = (window: string): string => window.replaceAll("_", "-")

const resetWordsOf = (limit: UsageLimit, now: number): string => {
  const wait = untilOf(limit.resetsAt, now)
  if (wait === "") return ""
  return ` · resets in ${wait}`
}

export const usageLimitWordsOf = (limit: UsageLimit, now: number): string => {
  const window = windowWordOf(limit.window)
  if (limit.exhausted) return `${window} limit reached${resetWordsOf(limit, now)}`
  if (limit.utilization === undefined) return ""
  return `${window} limit ${Math.round(limit.utilization * 100)}% used`
}

export function UsageLimitMark({ limit, now }: { readonly limit: UsageLimit | null; readonly now: number }) {
  if (limit === null) return null
  const words = usageLimitWordsOf(limit, now)
  if (words === "") return null
  if (limit.exhausted) return <Chip tone="amber" mono={false} title={limit.detail} data-usage-limit="exhausted">{words}</Chip>
  return <span title={limit.detail} data-usage-limit="warning">{words}</span>
}
