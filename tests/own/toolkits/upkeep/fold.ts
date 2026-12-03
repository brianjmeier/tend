import { SAID_LINE_CHARS } from "./bounds"
import type { After, Call, Words } from "./record"

const TIME = /\d{4}-\d{2}-\d{2}[T ][\d:.]+Z?/g

const RUN = /[\w./:-]+/g

const numbered = (run: string): string => (/\d/.test(run) ? "#" : run)

const WORDS_TO_KEY = 3

const spaced = (said: string): string => said.toLowerCase().replace(/\s+/g, " ").trim()

export const masked = (said: string): string => spaced(said.replace(TIME, "#").replace(RUN, numbered))

const CLOSING = " .,;:!?"

const closed = (line: string): string => {
  const at = { end: line.length }
  while (at.end > 0 && CLOSING.includes(line.charAt(at.end - 1))) at.end -= 1
  return line.slice(0, at.end)
}

const firstLine = (said: string): string | null => {
  const line = said.split("\n", 1).join("")
  return line.length > SAID_LINE_CHARS ? null : closed(masked(line))
}

const keysAFold = (line: string): boolean => line.split(" ").filter((word) => /\w/.test(word.replace(/#/g, ""))).length >= WORDS_TO_KEY

const troubled = (one: Call): string | null => {
  if ((one.outcome !== "refused" && one.outcome !== "failed") || one.said === null) return null
  const line = firstLine(one.said)
  return line !== null && keysAFold(line) ? line : null
}

const wordsOf = (report: Words): string => masked([report.title, report.tried, report.happened, report.expected, ...report.evidence].join("\n"))

const escaped = (line: string): string => line.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

const holds = (quoted: string, line: string): boolean => new RegExp(`(^|\\W)${escaped(line)}($|\\W)`).test(quoted)

const foldedOn = (report: Words, calls: readonly Call[]): Call | null => {
  const quoted = wordsOf(report)
  const quotes = (one: Call): boolean => {
    const line = troubled(one)
    return line !== null && holds(quoted, line)
  }
  return [...calls].reverse().find(quotes) ?? null
}

export const afterOf = (report: Words, calls: readonly Call[]): After | null => {
  const found = foldedOn(report, calls)
  if (found === null || (found.outcome !== "refused" && found.outcome !== "failed")) return null
  return { call: found.call, outcome: found.outcome }
}

export const foldWords = (report: Words, calls: readonly Call[]): string => {
  const found = foldedOn(report, calls)
  return found === null ? `words:${spaced(report.title)}` : `call:${found.call}:${troubled(found)}`
}

export const foldOf = (report: Words, calls: readonly Call[]): string => new Bun.CryptoHasher("sha256").update(foldWords(report, calls)).digest("hex")
