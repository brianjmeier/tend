import { z } from "zod/v4"

import { all, given, isWords, longWordIn, quoted, read, reasonsIn, wordsIn, wrong, type Read } from "../../given"
import { lines, part } from "../../part"
import { SIGNED } from "./explain.signature"

export const FINDING_WORDS = 40

export const LINE_WORDS = 20

export const QUESTION_WORDS = 20

export const CONTEXT_WORDS = 30

export const CONTEXT_SENTENCES = 3

export const WHO_WORDS = 8

export const EXPLAIN_ROWS = 6

export const EXPLAIN_WORDS = 300

export const UNSPACED_CHARS_PER_WORD = 3

export const MARKS = ["read in code", "tested", "assumed"] as const

export type Mark = (typeof MARKS)[number]

export const SEEN = ["seen", "unseen"] as const

export type Seen = (typeof SEEN)[number]

export type Claim = { readonly words: string; readonly mark: Mark }

export type Answered = { readonly question: string; readonly answer: Claim }

export type Change = { readonly before: string; readonly after: string; readonly mark: Mark }

export type Risk = { readonly who: string; readonly happens: string; readonly seen: Seen; readonly mark: Mark }

export type Choice = { readonly decision: string; readonly recommend: string; readonly why: string }

export type Explained = {
  readonly finding: Claim | null
  readonly questions: readonly Answered[]
  readonly context: readonly Claim[]
  readonly uses: readonly Claim[]
  readonly change: readonly Change[]
  readonly open: readonly string[]
  readonly risks: readonly Risk[]
  readonly untested: readonly string[]
  readonly decisions: readonly Choice[]
}

const MARKS_SAID = '"read in code", "tested" or "assumed"'

const SENTENCE_END = /[.!?]["')\]]*\s+["'([]*[A-Z0-9]/g

export const sentencesIn = (said: string): number => (said.trim() === "" ? 0 : (said.match(SENTENCE_END)?.length ?? 0) + 1)

type Line = { readonly what: string; readonly most: number; readonly more: string }

const ROW: Omit<Line, "what"> = { most: LINE_WORDS, more: "a row is a line, never a paragraph" }

const lineWrong = (said: string, { what, most, more }: Line): readonly string[] => {
  if (said.trim() === "") return [`${what} is empty: write it, or leave the whole row out`]
  if (sentencesIn(said) > 1) return [`${what} is one sentence, and ${quoted(said)} holds ${sentencesIn(said)}: ${more}`]
  if (wordsIn(said) > most) return [`${what} is at most ${most} words, and ${quoted(said)} holds ${wordsIn(said)}`]
  return longWordIn(said, `${what} has`)
}

const isMark = (value: unknown): value is Mark => (MARKS as readonly unknown[]).includes(value)

const markWrong = (mark: unknown, what: string): readonly string[] => (isMark(mark) ? [] : [`${what} is marked ${JSON.stringify(mark)}, and a claim is marked ${MARKS_SAID}: say how you know it`])

type Strings = { readonly 2: readonly [string, string]; readonly 3: readonly [string, string, string]; readonly 4: readonly [string, string, string, string] }

const isStrings = <N extends keyof Strings>(value: unknown, count: N): value is Strings[N] => Array.isArray(value) && value.length === count && value.every(isWords)

const bareWrong = (what: string, written: string, value: string): Read<never> => wrong(`${what} is ${JSON.stringify(value)}, words alone: every row is a list in its own brackets, so one row alone is written [${written}]`)

const shapeWrong = (what: string, written: string, value: unknown): Read<never> => (isWords(value) ? bareWrong(what, written, value) : wrong(`${what} is written ${written}, how you know it being ${MARKS_SAID}, and this one is ${JSON.stringify(value)}`))

const checked = <T>(reasons: readonly string[], value: () => T): Read<T> => (reasons.length > 0 ? wrong(...reasons) : read(value()))

const claimOf = (value: unknown, line: Line): Read<Claim> => {
  if (!isStrings(value, 2)) return shapeWrong(line.what, '["one line", "how you know it"]', value)
  const [said, mark] = value
  return checked([...lineWrong(said, line), ...markWrong(mark, line.what)], () => ({ words: said, mark: mark as Mark }))
}

const answeredOf = (value: unknown, at: number): Read<Answered> => {
  const what = `question ${at}`
  if (!isStrings(value, 3)) return shapeWrong(what, '["the question", "its answer in a line", "how you know it"]', value)
  const [question, answer, mark] = value
  const reasons = [...lineWrong(question, { what, most: QUESTION_WORDS, more: "ask one thing at a time" }), ...lineWrong(answer, { what: `the answer to ${what}`, ...ROW }), ...markWrong(mark, `the answer to ${what}`)]
  return checked(reasons, () => ({ question, answer: { words: answer, mark: mark as Mark } }))
}

const changeOf = (value: unknown, at: number): Read<Change> => {
  const what = `row ${at} of change`
  if (!isStrings(value, 3)) return shapeWrong(what, '["before", "after", "how you know it"]', value)
  const [before, after, mark] = value
  return checked([...lineWrong(before, { what: `the before of ${what}`, ...ROW }), ...lineWrong(after, { what: `the after of ${what}`, ...ROW }), ...markWrong(mark, what)], () => ({ before, after, mark: mark as Mark }))
}

const isSeen = (value: unknown): value is Seen => (SEEN as readonly unknown[]).includes(value)

const riskOf = (value: unknown, at: number): Read<Risk> => {
  const what = `risk ${at}`
  if (!isStrings(value, 4)) return shapeWrong(what, '["who meets it", "what happens to them", "seen" or "unseen", "how you know it"]', value)
  const [who, happens, seen, mark] = value
  const unseen = isSeen(seen) ? [] : [`whether ${what} would be seen is "seen" or "unseen", and this one is ${JSON.stringify(seen)}`]
  const reasons = [...lineWrong(who, { what: `who meets ${what}`, most: WHO_WORDS, more: "name who, and say what happens next" }), ...lineWrong(happens, { what: `what happens in ${what}`, ...ROW }), ...unseen, ...markWrong(mark, what)]
  return checked(reasons, () => ({ who, happens, seen: seen as Seen, mark: mark as Mark }))
}

const choiceOf = (value: unknown, at: number): Read<Choice> => {
  const what = `decision ${at}`
  const written = '["the decision", "what you recommend", "why"]'
  if (isWords(value)) return bareWrong(what, written, value)
  if (!isStrings(value, 3)) return wrong(`${what} is written ${written}, and this one is ${JSON.stringify(value)}`)
  const [decision, recommend, why] = value
  return checked([...lineWrong(decision, { what, ...ROW }), ...lineWrong(recommend, { what: `the recommendation of ${what}`, ...ROW }), ...lineWrong(why, { what: `why for ${what}`, ...ROW })], () => ({ decision, recommend, why }))
}

const plainOf = (value: unknown, line: Line): Read<string> => (isWords(value) ? checked(lineWrong(value, line), () => value) : wrong(`${line.what} is one line of words, and this one is ${JSON.stringify(value)}`))

const rowsOf =
  <T>(field: string, each: (value: unknown, at: number) => Read<T>) =>
  (value: unknown): Read<readonly T[]> => {
    if (!Array.isArray(value)) return wrong(`${field} is a list, [] when it has nothing`)
    if (value.length > EXPLAIN_ROWS) return wrong(`${field} holds at most ${EXPLAIN_ROWS} rows, and this one holds ${value.length}: keep the ones the person needs`)
    return all(value.map((one, at) => each(one, at + 1)))
  }

const findingOf = (value: unknown): Read<Claim | null> => {
  if (Array.isArray(value) && value.length === 0) return read(null)
  return claimOf(value, { what: "the finding", most: FINDING_WORDS, more: "say the rest in context or in the rows" })
}

const contextOf = (value: unknown): Read<readonly Claim[]> => {
  if (Array.isArray(value) && value.length > CONTEXT_SENTENCES) return wrong(`context is at most ${CONTEXT_SENTENCES} sentences, and this one holds ${value.length}: keep the ${CONTEXT_SENTENCES} the person needs`)
  return rowsOf("context", (one, at) => claimOf(one, { what: `sentence ${at} of context`, most: CONTEXT_WORDS, more: "give each sentence its own row" }))(value)
}

const questionsOf = rowsOf("questions", answeredOf)

const usesOf = rowsOf("uses", (one, at) => claimOf(one, { what: `row ${at} of uses`, ...ROW }))

const changesOf = rowsOf("change", changeOf)

const openOf = rowsOf("open", (one, at) => plainOf(one, { what: `row ${at} of open`, ...ROW }))

const risksOf = rowsOf("risks", riskOf)

const untestedOf = rowsOf("untested", (one, at) => plainOf(one, { what: `row ${at} of untested`, ...ROW }))

const decisionsOf = rowsOf("decisions", choiceOf)

type Given = { readonly [K in keyof Explained]: unknown }

const valueOf = <T>(given: Read<T>, empty: T): T => (given.kind === "read" ? given.value : empty)

export const explainedOf = (props: Given): Read<Explained> => {
  const given = { finding: findingOf(props.finding), questions: questionsOf(props.questions), context: contextOf(props.context), uses: usesOf(props.uses), change: changesOf(props.change), open: openOf(props.open), risks: risksOf(props.risks), untested: untestedOf(props.untested), decisions: decisionsOf(props.decisions) }
  const reasons = (Object.entries(given) as readonly (readonly [string, Read<unknown>])[]).flatMap(([field, one]) => reasonsIn(one).map((reason) => `${field}: ${reason}`))
  if (reasons.length > 0) return wrong(...reasons)
  return read({
    finding: valueOf(given.finding, null),
    questions: valueOf(given.questions, []),
    context: valueOf(given.context, []),
    uses: valueOf(given.uses, []),
    change: valueOf(given.change, []),
    open: valueOf(given.open, []),
    risks: valueOf(given.risks, []),
    untested: valueOf(given.untested, []),
    decisions: valueOf(given.decisions, []),
  })
}

const isEmpty = (explained: Explained): boolean => explained.finding === null && Object.values(explained).every((field) => !Array.isArray(field) || field.length === 0)

export const Explain = part({
  name: "Explain",
  description: `Explains one thing to the person so they can decide, in nine fields in this order, each a list, [] when it has nothing, and one row alone still in its own brackets: finding, ["one sentence of what you found", mark]; questions, the person's own, [["question", "its answer in a line", mark]]; context, at most ${CONTEXT_SENTENCES}, [["one sentence", mark]]; uses, what it does for a user, [["one line", mark]]; change, [["before", "after", mark]]; open, what is still open, ["one line", "another"]; risks, [["who meets it", "what happens to them", "seen" or "unseen", mark]]; untested, ["one line"]; decisions, the person's to make, [["the decision", "what you recommend", "why"]]. A mark says how you know the claim: ${MARKS_SAID}. Each row is one sentence of at most ${LINE_WORDS} words, the finding at most ${FINDING_WORDS}; at most ${EXPLAIN_ROWS} rows a field.`,
  props: z
    .object({ finding: given(findingOf), questions: given(questionsOf), context: given(contextOf), uses: given(usesOf), change: given(changesOf), open: given(openOf), risks: given(risksOf), untested: given(untestedOf), decisions: given(decisionsOf) })
    .superRefine((props, context) => {
      const explained = explainedOf(props)
      if (explained.kind === "read" && isEmpty(explained.value)) context.addIssue({ code: "custom", message: "draws nothing with every field []: give at least the finding" })
    }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Stack("stack", [orchard])',
      'orchard = Explain(["Nets in Orchard are now ordered before they are hung, so a row never hangs out of turn.", "tested"], [["Does Fern see the change?", "Only in the order of her rows.", "read in code"]], [["Orchard hung nets in the order they arrived.", "read in code"]], [["A crew hangs rows top to bottom in the order shown.", "tested"]], [["Rows hung as they arrived.", "Rows hung by their number.", "tested"]], ["Whether the phone list follows the same order."], [["A crew on an old app", "Rows show in the old order until it updates.", "unseen", "assumed"]], ["A garden of more than forty rows."], [["Ship it now or wait for the phone list?", "Ship it now.", "The phone list reads the same order."]])',
    ),
    narrow: true,
  },
})
