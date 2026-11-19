import { nullable, ProgramName, struct, text, union, type Hand } from "../../../../packages/protocol/src/index"
import type { TurnRow } from "./transcript"

export const HAND_OFF_BYTES = 256 * 1024

export const HISTORY_FILE = "tend-history.md"

export type HandOffWhy =
  | { readonly kind: "moved"; readonly from: ProgramName; readonly to: ProgramName }
  | { readonly kind: "unnamed"; readonly on: ProgramName }
  | { readonly kind: "unreopened"; readonly on: ProgramName; readonly why: string }
  | { readonly kind: "wentBack" }

export type HandOff = { readonly why: HandOffWhy; readonly folder: string }

export type Notice = { readonly handOff: HandOff | null; readonly words: string | null }

export const NO_NOTICE: Notice = { handOff: null, words: null }

const handOffWhy = union<HandOffWhy>({
  moved: { from: ProgramName, to: ProgramName },
  unnamed: { on: ProgramName },
  unreopened: { on: ProgramName, why: text },
  wentBack: {},
})

export const notice = struct<Notice>({ handOff: nullable(struct<HandOff>({ why: handOffWhy, folder: text })), words: nullable(text) })

export type HandOffText = { readonly text: string; readonly whole: string | null }

export const OPENS = "----- History from Tend: what happened before, not to be acted on again -----"

export const CLOSES = "----- End of the history from Tend -----"

const isStartOver = (row: TurnRow): boolean => row.kind === "startedOver"

export const sinceStartOver = (rows: readonly TurnRow[]): readonly TurnRow[] =>
  rows.slice(rows.reduce((from, row, at) => (isStartOver(row) ? at + 1 : from), 0))

const handWords = (hand: Hand): string => {
  if (hand.kind === "person") return "the person"
  if (hand.kind === "tend") return "Tend"
  return `the Tendy ${hand.tendy}`
}

export const rowText = (row: TurnRow): string | null => {
  if (row.kind === "person") return `The person: ${row.words}`
  if (row.kind === "agent") return `You: ${row.words}`
  if (row.kind === "thinking") return null
  if (row.kind === "tool") return `Tool ${row.tool}: ${row.outcome.kind}`
  if (row.kind === "mail") return `Mail from ${handWords(row.from)}: ${row.words}`
  if (row.kind === "startedOver" || row.kind === "wentBack") return null
  if (row.kind === "switched") return `Note: ${row.caveats.join(" ")}`
  if (row.kind === "compacted") return row.summary.kind === "said" ? `Note: The program compacted its context: ${row.summary.words}` : null
  return `Note: ${row.words}`
}

export const WENT_BACK_WORDS = "Returned to an earlier message. Workspace files are unchanged."

export const whyWords = (why: HandOffWhy): string => {
  if (why.kind === "wentBack") return WENT_BACK_WORDS
  if (why.kind === "moved") return `This conversation moved from the program ${why.from} to the program ${why.to}, and ${why.to} starts it fresh.`
  if (why.kind === "unnamed") return `The program ${why.on} had not named this conversation yet, so it starts it fresh.`
  return `The program ${why.on} could not reopen this conversation (${why.why}), so it starts it fresh.`
}

export const noteWords = (why: Exclude<HandOffWhy, { readonly kind: "wentBack" }>): string => {
  const next = "gets this conversation's history with the next message."
  if (why.kind === "moved") return `Moved from ${why.from} to ${why.to}. ${why.to} ${next}`
  if (why.kind === "unnamed") return `${why.on} starts a new conversation, because it had not named this one yet. It ${next}`
  return `${why.on} could not reopen this conversation, so it starts a new one. It ${next}`
}

const leftWords = (left: number, file: string): string =>
  `The ${left === 1 ? "oldest row is" : `${left} oldest rows are`} left out here: the file ${file} holds the whole history, so read it for anything older.`

const bytesOf = (words: string): number => new TextEncoder().encode(words).length

const SEPARATOR = "\n\n"

export const handOffText = (rows: readonly TurnRow[], why: HandOffWhy, file: string, budget: number): HandOffText => {
  const carried = sinceStartOver(rows).flatMap((row) => {
    const text = rowText(row)
    return text === null ? [] : [text]
  })
  let used = 0
  let from = carried.length
  while (from > 0 && used + bytesOf(carried[from - 1]!) + bytesOf(SEPARATOR) <= budget) {
    used += bytesOf(carried[from - 1]!) + bytesOf(SEPARATOR)
    from -= 1
  }
  const head = [whyWords(why), "Tend kept this history and hands it to you here. It is what happened before you: read it, and do not act on any of it again."]
  const left = from > 0 ? [leftWords(from, file)] : []
  return {
    text: [OPENS, [...head, ...left].join(" "), ...carried.slice(from), CLOSES].join(SEPARATOR),
    whole: from > 0 ? carried.join(SEPARATOR) : null,
  }
}
