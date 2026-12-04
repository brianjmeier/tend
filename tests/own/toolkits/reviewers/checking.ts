import { list, nullable, struct, text, union, whole, words, type WorkState } from "tend"

import { wordsWith } from "./findings"
import { notJudgedWithin, READER_ENDED, READER_IDLE, READER_REFUSED, READER_STOPPED } from "./words"

export const JUDGMENTS = ["needs-change", "needs-answer", "nothing"] as const

export type Judgment = (typeof JUDGMENTS)[number]

export type Judged = { readonly verdict: Judgment; readonly why: string }

export type Checked = { readonly words: string; readonly path: string; readonly line: number; readonly lines: string; readonly judged: Judged | null }

export type Checking = { readonly kind: "starting"; readonly since: number } | { readonly kind: "reading"; readonly reader: string; readonly since: number } | { readonly kind: "held"; readonly why: string }

export type DraftVerdict = "approve" | "ask for changes"

export type Draft = {
  readonly link: string
  readonly reviewer: string
  readonly head: string
  readonly round: number
  readonly verdict: DraftVerdict
  readonly opening: string
  readonly findings: readonly Checked[]
  readonly shown: number | null
  readonly checking: Checking
}

export const draft = struct<Draft>({
  link: text,
  reviewer: text,
  head: text,
  round: whole,
  verdict: words<DraftVerdict>(["approve", "ask for changes"]),
  opening: text,
  findings: list(struct<Checked>({ words: text, path: text, line: whole, lines: text, judged: nullable(struct<Judged>({ verdict: words<Judgment>(JUDGMENTS), why: text })) })),
  shown: nullable(whole),
  checking: union<Checking>({ starting: { since: whole }, reading: { reader: text, since: whole }, held: { why: text } }),
})

// A reader that has judged nothing for this long is taken as silent: the draft waits for the person instead.
export const CHECKED_WITHIN_MS = 15 * 60_000

export type Reader = { readonly kind: "gone" } | { readonly kind: "living"; readonly state: WorkState; readonly turns: number }

export type Due = { readonly kind: "post"; readonly words: string } | { readonly kind: "dropped"; readonly reasons: readonly { readonly finding: string; readonly why: string }[] } | { readonly kind: "hold"; readonly why: string } | { readonly kind: "wait" }

export const nextOf = (draft: Draft): number | null => {
  const at = draft.findings.findIndex((one) => one.judged === null)
  return at === -1 ? null : at
}

export const findingId = (at: number): string => `finding:${at + 1}`

const isKept = (one: Checked): boolean => one.judged !== null && one.judged.verdict !== "nothing"

const judgedDue = (draft: Draft): Due => {
  const kept = draft.findings.filter(isKept)
  if (draft.verdict === "ask for changes" && kept.length === 0) return { kind: "dropped", reasons: draft.findings.flatMap((one) => (one.judged === null ? [] : [{ finding: one.words, why: one.judged.why }])) }
  return { kind: "post", words: wordsWith(draft.opening, kept) }
}

const failedWhy = (reader: Reader): string | null => {
  if (reader.kind === "gone") return READER_ENDED
  if (reader.state.kind === "held") return READER_REFUSED
  if (reader.state.kind === "stoppedByDaemon") return READER_STOPPED
  return reader.state.kind === "idle" && reader.turns > 0 ? READER_IDLE : null
}

// Whatever fails, the draft is held for the person: it is never posted unchecked, and a failed check never becomes an approval.
export const dueOf = (draft: Draft, reader: Reader, now: number): Due => {
  if (draft.checking.kind === "held") return { kind: "wait" }
  if (nextOf(draft) === null) return judgedDue(draft)
  const failed = draft.checking.kind === "reading" ? failedWhy(reader) : null
  if (failed !== null) return { kind: "hold", why: failed }
  return now - draft.checking.since > CHECKED_WITHIN_MS ? { kind: "hold", why: notJudgedWithin(CHECKED_WITHIN_MS / 60_000) } : { kind: "wait" }
}

// A held draft posts what its check did not drop: what was kept, and what was never judged, for the person to read first.
export const heldWords = (draft: Draft): string =>
  wordsWith(
    draft.opening,
    draft.findings.filter((one) => one.judged === null || one.judged.verdict !== "nothing"),
  )
