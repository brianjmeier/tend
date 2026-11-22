import type { Tend } from "tend"

import type { PrRef } from "./reads"
import { change, FINDING_VERDICTS, type FindingVerdict, type Judged } from "./record"
import { blank, invalid, wrote, type Wrote } from "./send"

export type Judging = { readonly finding: string; readonly head: string; readonly verdict: string; readonly why: string; readonly by: string; readonly at: number }

const FINDING = /^(comment-review|comment|thread):\S+$/

const verdictOf = (word: string): FindingVerdict | null => FINDING_VERDICTS.find((one) => one === word) ?? null

const refusal = (judging: Judging): string | null => {
  if (blank(judging.why) || /[\r\n]/.test(judging.why.trim())) return "a verdict says why in one sentence on one line"
  if (!FINDING.test(judging.finding)) return `a verdict judges one finding as pr.owes names it, comment-review:, comment: or thread: and its id, not ${JSON.stringify(judging.finding)}`
  if (blank(judging.head)) return "a verdict names the head it was judged at"
  return null
}

export const keepVerdict = async (tend: Pick<Tend, "store">, ref: PrRef, judging: Judging): Promise<Wrote> => {
  const verdict = verdictOf(judging.verdict)
  if (verdict === null) return invalid(`a verdict is needs-change, needs-answer or nothing, not ${JSON.stringify(judging.verdict)}`)
  const refused = refusal(judging)
  if (refused !== null) return invalid(refused)
  const judged: Judged = { finding: judging.finding, head: judging.head, verdict, why: judging.why.trim(), by: judging.by, at: judging.at }
  const changed = await change(tend, ref, (record) => ({
    record: { ...record, verdicts: [...record.verdicts.filter((one) => one.head === judged.head && one.finding !== judged.finding), judged] },
    value: null,
  }))
  if (changed.kind === "refused") return changed
  return wrote({ kept: judged.finding, verdict, head: judged.head })
}
