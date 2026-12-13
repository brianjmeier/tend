import { list, struct, text, words } from "./decode"
import { TendyId } from "./ids"
import { ROW_TONES, type RowTone } from "./readings"

export type Chip = { readonly words: string; readonly tone: RowTone }

export type LiveWord = { readonly chip: Chip; readonly card: string }

export type FoundWord = { readonly said: string; readonly chip: Chip; readonly card: string }

export type WordsAsked = { readonly garden: TendyId; readonly texts: readonly string[] }

export type WordsFound = { readonly found: readonly FoundWord[]; readonly plain: readonly string[] }

const chip = struct<Chip>({ words: text, tone: words(ROW_TONES) })

export const liveWord = struct<LiveWord>({ chip, card: text })

export const wordsAsked = struct<WordsAsked>({ garden: TendyId, texts: list(text) })

export const wordsFound = struct<WordsFound>({ found: list(struct<FoundWord>({ said: text, chip, card: text })), plain: list(text) })
