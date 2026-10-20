import { MAX_ROUNDS } from "./rounds"
import type { Stage } from "./stage"

export type LoopNouns = { readonly subject: string; readonly review: string }

export type LoopSaid = { readonly stage: Stage; readonly rounds: number; readonly findings: number }

export const findingsOpenWord = (count: number): string => `${count} finding${count === 1 ? "" : "s"} open`
const roundWord = (nouns: LoopNouns, round: number): string => `${nouns.review} · round ${round} of ${MAX_ROUNDS}`

const HEADLINES: { readonly [S in Stage]: (nouns: LoopNouns, said: LoopSaid) => string } = {
  asking: (nouns) => `${nouns.review} · asks you`,
  reviewing: (nouns, said) => roundWord(nouns, said.rounds + 1),
  waiting: (nouns, said) => roundWord(nouns, said.rounds + 1),
  revising: (nouns, said) => `${roundWord(nouns, said.rounds)} · ${findingsOpenWord(said.findings)}`,
  "out-of-rounds": (nouns, said) => `${nouns.review} · out of rounds · ${findingsOpenWord(said.findings)}`,
  approved: (nouns) => `${nouns.review} approved`,
}

export const loopHeadline = (nouns: LoopNouns, said: LoopSaid): string => HEADLINES[said.stage](nouns, said)

const capitalized = (word: string): string => `${word.charAt(0).toUpperCase()}${word.slice(1)}`

export const needsChangesLine = (nouns: LoopNouns, at: string): string => `${capitalized(nouns.review)} of ${nouns.subject} ${at} needs changes:`

export const earlierRoundWords = (lead: string, findings: readonly string[], since: string | null): string =>
  [lead, ...findings.map((finding) => `- ${finding}`), ...(since === null ? [] : [since])].join("\n")

export const reviseOrAsk = (ask: string): string =>
  `If addressing the findings would change the scope or design of the solution drastically, do not do it: ${ask}.`
