import { decodeWith, liveWord, type FoundWord, type Json, type WordsFound } from "../../protocol/src/index"
import type { Timers } from "../../world/src/index"
import type { ToolkitId } from "./ids"
import { readSource, type Opening } from "./tend"
import type { LiveWords, Toolkit } from "./toolkit"

export const MOST_WORDS = 40

export type Words = {
  readonly timers: Timers
  readonly toolkits: () => readonly Toolkit[]
  readonly hand: (toolkit: ToolkitId) => Opening
  readonly report: (what: string, error: unknown) => void
}

type Said = { readonly toolkit: ToolkitId; readonly word: LiveWords; readonly said: string }

const saidIn = (toolkits: readonly Toolkit[], texts: readonly string[]): readonly Said[] => {
  const seen = new Map<string, Said>()
  for (const toolkit of toolkits)
    for (const word of toolkit.words)
      for (const text of texts)
        for (const match of text.matchAll(word.pattern)) if (match[0] !== "" && !seen.has(match[0])) seen.set(match[0], { toolkit: toolkit.id, word, said: match[0] })
  return [...seen.values()].slice(0, MOST_WORDS)
}

type Read = { readonly kind: "found"; readonly found: FoundWord } | { readonly kind: "plain"; readonly said: string } | { readonly kind: "unread" }

const readOne = async (words: Words, one: Said): Promise<Read> => {
  const outcome = await readSource(words.timers, words.hand(one.toolkit), (tend) => one.word.read(tend, one.said) as Promise<Json>)
  if (outcome.kind === "failed") {
    words.report(`${one.toolkit} could not say more about ${one.said}, so it is shown as it was`, new Error(outcome.why))
    return { kind: "unread" }
  }
  if (outcome.value === null) return { kind: "plain", said: one.said }
  const read = decodeWith(liveWord, outcome.value)
  if (read.kind === "decoded") return { kind: "found", found: { said: one.said, ...read.value } }
  words.report(`${one.toolkit} said more about ${one.said} in a shape a chip cannot draw, so it is shown as it was`, new Error(read.why))
  return { kind: "unread" }
}

export const findWords = async (words: Words, texts: readonly string[]): Promise<WordsFound> => {
  const reads = await Promise.all(saidIn(words.toolkits(), texts).map((one) => readOne(words, one)))
  return { found: reads.flatMap((one) => (one.kind === "found" ? [one.found] : [])), plain: reads.flatMap((one) => (one.kind === "plain" ? [one.said] : [])) }
}
