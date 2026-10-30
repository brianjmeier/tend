import { SIGNED_OUT_WINDOW, type UsageLimit } from "../../tend/src/handle"
import { limitKindOf } from "../../tend/src/limit-words"
import { atClockWords } from "./clock-words"
import { Chip } from "./primitives"

/** The plain kind of a limit: the provider's own when it said one, else its window's. */
export const limitKindWordsOf = (limit: Pick<UsageLimit, "kind" | "window">): string =>
  limit.kind ?? limitKindOf(limit.window) ?? `${limit.window.replaceAll("_", "-")} limit`

/** "frees at 11:20" on the person's clock; empty when the reset is unknown. */
export const freesAtWordsOf = (until: string | null | undefined, now: number, zone: string): string => {
  const instant = until === null || until === undefined ? Number.NaN : Date.parse(until)
  return Number.isNaN(instant) ? "" : `frees ${atClockWords(instant, now, zone)}`
}

const joined = (words: readonly string[]): string => words.filter((word) => word !== "").join(" · ")

const meanwhileWordsOf = (meanwhile: UsageLimit["meanwhile"]): string => {
  if (meanwhile === undefined) return ""
  if (meanwhile.kind === "moved") return `moved to ${meanwhile.to}`
  return meanwhile.until === null ? "held until it answers" : "held until then"
}

export const usageLimitWordsOf = (limit: UsageLimit, now: number, zone: string): string => {
  if (limit.window === SIGNED_OUT_WINDOW) return "Signed out"
  if (limit.exhausted) return joined([limit.account ?? "", limitKindWordsOf(limit), freesAtWordsOf(limit.resetsAt, now, zone)])
  if (limit.utilization === undefined) return ""
  return `${limit.window.replaceAll("_", "-")} limit ${Math.round(limit.utilization * 100)}% used`
}

export const usageLimitReasonOf = (limit: UsageLimit): string =>
  limit.window === SIGNED_OUT_WINDOW || !limit.exhausted ? "" : joined([limit.reason ?? "", meanwhileWordsOf(limit.meanwhile)])

export type UsageReading = { readonly limit: UsageLimit; readonly now: number; readonly zone: string }

export function UsageLimitMark({ usage }: { readonly usage: UsageReading | null }) {
  if (usage === null) return null
  const { limit, now, zone } = usage
  const words = usageLimitWordsOf(limit, now, zone)
  if (words === "") return null
  if (!limit.exhausted) return <span title={limit.detail} data-usage-limit="warning">{words}</span>
  const reason = usageLimitReasonOf(limit)
  const chip = <Chip tone="amber" mono={false} title={limit.detail} data-usage-limit="exhausted">{words}</Chip>
  if (reason === "") return chip
  return (
    <span className="inline-flex min-w-0 flex-col items-end gap-px">
      {chip}
      <span className="max-w-full truncate font-sans text-fact text-muted" data-usage-limit-reason="">{reason}</span>
    </span>
  )
}
