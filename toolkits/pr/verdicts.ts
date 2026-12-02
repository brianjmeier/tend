import { unseenEscaped, type Tend } from "tend"

import type { PrRef } from "./reads"
import { change, FINDING_VERDICTS, type FindingVerdict, type Judged } from "./record"
import { blank, clipped, invalid, wrote, type Wrote } from "./send"

export type Judging = { readonly finding: string; readonly read: string; readonly verdict: string; readonly why: string; readonly to: string; readonly by: string; readonly at: number }

export const VERDICTS_KEPT_AT_MOST = 200

const FINDING = /^(comment-review|comment|thread):\S+$/
const BREAK = /[\r\n\v\f\u0085\u2028\u2029]/
const ECHO_AT_MOST = 60

export const SENTENCE_AT_MOST = 300

export const echoed = (words: string): string => JSON.stringify(clipped(words, ECHO_AT_MOST))

const verdictOf = (word: string): FindingVerdict | null => FINDING_VERDICTS.find((one) => one === word) ?? null

const refusal = (judging: Judging): string | null => {
  if (blank(judging.why) || BREAK.test(judging.why.trim())) return "a verdict says why in one sentence on one line"
  const length = [...judging.why.trim()].length
  if (length > SENTENCE_AT_MOST) return `a verdict says why in at most ${SENTENCE_AT_MOST} characters, and this one has ${length}`
  if (!FINDING.test(judging.finding)) return `a verdict judges one finding as pr.owes names it, comment-review:, comment: or thread: and its id, not ${echoed(judging.finding)}`
  if (blank(judging.read)) return "a verdict names the words it read"
  return null
}

export const keepVerdict = async (tend: Pick<Tend, "store">, ref: PrRef, judging: Judging): Promise<Wrote> => {
  const verdict = verdictOf(judging.verdict)
  if (verdict === null) return invalid(`a verdict is needs-change, needs-answer or nothing, not ${echoed(judging.verdict)}`)
  const refused = refusal(judging)
  if (refused !== null) return invalid(refused)
  const judged: Judged = { finding: judging.finding, read: judging.read, verdict, why: unseenEscaped(judging.why.trim()), to: judging.to, by: judging.by, at: judging.at }
  const changed = await change(tend, ref, (record) => ({
    record: { ...record, verdicts: [...record.verdicts.filter((one) => one.finding !== judged.finding), judged].slice(-VERDICTS_KEPT_AT_MOST) },
    value: null,
  }))
  if (changed.kind === "refused") return changed
  return wrote({ kept: judged.finding, verdict })
}
