import type { Row, TranscriptRow } from "../../../../packages/protocol/src/index"

export type ViewerClock = { readonly timeZone: string; readonly locale: string }

const agentSide = (kind: TranscriptRow["kind"] | null): boolean => kind === "agent" || kind === "tool" || kind === "thinking"

const opensAfter = (kind: TranscriptRow["kind"], previous: TranscriptRow["kind"] | null): boolean =>
  kind === "person" || kind === "answer" || kind === "mail" || (agentSide(kind) && !agentSide(previous))

const isAnswerLetter = (row: TranscriptRow): boolean => row.kind === "mail" && row.about.kind === "answer"

export const turnTimesOf = (rows: readonly Row[]): ReadonlyMap<number, string> =>
  new Map(rows.flatMap((one, index) => (!isAnswerLetter(one.row) && opensAfter(one.row.kind, rows[index - 1]?.row.kind ?? null) ? [[one.n, one.at] as const] : [])))

const dayOf = (instant: number, timeZone: string): string => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(instant)

export const turnTimeWords = (at: string, now: number, clock: ViewerClock): string => instantWords(Date.parse(at), now, clock)

export const instantWords = (instant: number, now: number, clock: ViewerClock): string => {
  const { timeZone, locale } = clock
  const time = new Intl.DateTimeFormat(locale, { timeZone, hour: "numeric", minute: "2-digit" }).format(instant)
  if (dayOf(instant, timeZone) === dayOf(now, timeZone)) return time
  const day = new Intl.DateTimeFormat(locale, { timeZone, month: "short", day: "numeric" }).format(instant)
  return `${day} ${time}`
}
