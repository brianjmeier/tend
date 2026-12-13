import type { AgainAnswer } from "../../../../../../packages/protocol/src/index"
import type { RowsQuiet, RowsRead } from "../../../../../../packages/view/src/index"
import { turnTimeWords, type ViewerClock } from "../../../transcript/turn-time"

const PRESSES_WAIT = "Its presses wait until it reads again."

const readWords = (at: string | null, now: number, clock: ViewerClock): string => (at === null ? "Not read yet." : `Read ${turnTimeWords(at, now, clock)}.`)

const failedWords = (why: string, since: string | null, now: number, clock: ViewerClock): string => (since === null ? `Could not read: ${why}` : `Could not read since ${turnTimeWords(since, now, clock)}: ${why}`)

const quietWords = (quiet: RowsQuiet, now: number, clock: ViewerClock): string => (quiet.since === null ? `${quiet.machine} has not answered yet.` : `${quiet.machine} has not answered since ${turnTimeWords(quiet.since, now, clock)}.`)

export const ageWords = (read: RowsRead, now: number, clock: ViewerClock): string | null => {
  if (read.failed !== null) return [readWords(read.at, now, clock), failedWords(read.failed.why, read.failed.since, now, clock)].join(" ") + (read.failed.pressesWait ? `. ${PRESSES_WAIT}` : "")
  return read.quiet === null ? null : quietWords(read.quiet, now, clock)
}

export const againWords = (answer: AgainAnswer, name: string, now: number, clock: ViewerClock): string | null => {
  if (answer.kind === "read") return null
  if (answer.kind === "resting") return `${name} asked to rest until ${turnTimeWords(answer.until, now, clock)}; it reads again by itself then.`
  if (answer.kind === "soon") return `It read at ${turnTimeWords(answer.tried, now, clock)}, moments ago: press again in a few seconds.`
  return answer.words
}
