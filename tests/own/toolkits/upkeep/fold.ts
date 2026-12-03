import type { Call, Words } from "./record"

const TIME = /\d{4}-\d{2}-\d{2}[T ][\d:.]+Z?/g

const WITH_A_DIGIT = /[\w./:-]*\d[\w./:-]*/g

const spaced = (said: string): string => said.toLowerCase().replace(/\s+/g, " ").trim()

export const masked = (said: string): string => spaced(said.replace(TIME, "#").replace(WITH_A_DIGIT, "#"))

const firstLine = (said: string): string => masked(said.split("\n")[0] ?? "")

const troubled = (one: Call): string | null => ((one.outcome === "refused" || one.outcome === "failed") && one.said !== null ? firstLine(one.said) : null)

const wordsOf = (report: Words): string => masked([report.title, report.tried, report.happened, report.expected, ...report.evidence].join("\n"))

export const foldedOn = (report: Words, calls: readonly Call[]): Call | null => {
  const quoted = wordsOf(report)
  const quotes = (one: Call): boolean => {
    const line = troubled(one)
    return line !== null && line.length > 0 && quoted.includes(line)
  }
  return [...calls].reverse().find(quotes) ?? null
}

export const foldWords = (report: Words, calls: readonly Call[]): string => {
  const found = foldedOn(report, calls)
  return found === null ? `words:${spaced(report.title)}` : `call:${found.call}:${troubled(found)}`
}

export const foldOf = foldWords
