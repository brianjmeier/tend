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
  readonly finding: Claim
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

const ABBREVIATIONS: readonly string[] = ["e.g.", "i.e.", "etc.", "vs.", "dr.", "mr.", "ms."]

const LATIN_END = /[.!?]+["')\]]*(?=\s+\S)/g

const WIDE_END = /[。！？]+(?=\s*\S)/g

const tokenEndingAt = (said: string, end: number): string => said.slice(0, end).split(/\s/).at(-1)?.toLowerCase() ?? ""

const isAbbreviation = (said: string, end: number): boolean => ABBREVIATIONS.includes(tokenEndingAt(said, end).replace(/["')\]]+$/, ""))

const latinEnds = (said: string): number => [...said.matchAll(LATIN_END)].filter((stop) => !isAbbreviation(said, stop.index + stop[0].length)).length

export const sentencesIn = (said: string): number => (said.trim() === "" ? 0 : latinEnds(said) + (said.match(WIDE_END)?.length ?? 0) + 1)

const UNSPACED = /[\u0e00-\u0e7f\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uf900-\ufaff]/u

const LINE_BREAK = /[\r\n\u2028\u2029]/

const SENTENCE_RULE = "A sentence ends at . ! or ? followed by a space, and at 。！？; a stop inside a number, a version or a file name, or after e.g., i.e., etc., vs., Dr., Mr. or Ms., ends none"

type Line = { readonly what: string; readonly most: number; readonly more: string; readonly empty: string }

const ROW: Omit<Line, "what"> = { most: LINE_WORDS, more: "a row is a line, never a paragraph", empty: "write it, or leave the whole row out" }

const sizeWrong = (said: string, { what, most }: Line): readonly string[] => {
  if (UNSPACED.test(said)) {
    const cap = most * UNSPACED_CHARS_PER_WORD
    return [...said].length > cap ? [`${what} is at most ${cap} characters in a script written without spaces, and it holds ${[...said].length}: say it in fewer`] : []
  }
  if (wordsIn(said) > most) return [`${what} is at most ${most} words, and ${quoted(said)} holds ${wordsIn(said)}`]
  return longWordIn(said, `${what} has`)
}

const lineWrong = (said: string, line: Line): readonly string[] => {
  if (LINE_BREAK.test(said)) return [`${line.what} is one line, and it holds a line break: write each thing as its own row`]
  if (said.trim() === "") return [`${line.what} is empty: ${line.empty}`]
  if (sentencesIn(said) > 1) return [`${line.what} is one sentence, and ${quoted(said)} holds ${sentencesIn(said)}: ${line.more}`]
  return sizeWrong(said, line)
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
  const reasons = [...lineWrong(question, { ...ROW, what, most: QUESTION_WORDS, more: "ask one thing at a time" }), ...lineWrong(answer, { what: `the answer to ${what}`, ...ROW }), ...markWrong(mark, `the answer to ${what}`)]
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
  const reasons = [...lineWrong(who, { ...ROW, what: `who meets ${what}`, most: WHO_WORDS, more: "name who, and say what happens next" }), ...lineWrong(happens, { what: `what happens in ${what}`, ...ROW }), ...unseen, ...markWrong(mark, what)]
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

const FINDING_SHOWN = '["one sentence of what you found", "tested"]'

const findingOf = (value: unknown): Read<Claim> => {
  if (Array.isArray(value) && value.length === 0) return wrong(`the finding is one sentence and is always given, written ${FINDING_SHOWN}`)
  return claimOf(value, { what: "the finding", most: FINDING_WORDS, more: "say the rest in context or in the rows", empty: "write the one sentence of what you found" })
}

const contextOf = (value: unknown): Read<readonly Claim[]> => {
  if (Array.isArray(value) && value.length > CONTEXT_SENTENCES) return wrong(`context is at most ${CONTEXT_SENTENCES} sentences, and this one holds ${value.length}: keep the ${CONTEXT_SENTENCES} the person needs`)
  return rowsOf("context", (one, at) => claimOf(one, { ...ROW, what: `sentence ${at} of context`, most: CONTEXT_WORDS, more: "give each sentence its own row" }))(value)
}

const questionsOf = rowsOf("questions", answeredOf)

const usesOf = rowsOf("uses", (one, at) => claimOf(one, { what: `row ${at} of uses`, ...ROW }))

const changesOf = rowsOf("change", changeOf)

const openOf = rowsOf("open", (one, at) => plainOf(one, { what: `row ${at} of open`, ...ROW }))

const risksOf = rowsOf("risks", riskOf)

const untestedOf = rowsOf("untested", (one, at) => plainOf(one, { what: `row ${at} of untested`, ...ROW }))

const decisionsOf = rowsOf("decisions", choiceOf)

type Given = { readonly [K in keyof Explained]: unknown }

const fieldsOf = (props: Given): Read<Explained> => {
  const finding = findingOf(props.finding)
  const questions = questionsOf(props.questions)
  const context = contextOf(props.context)
  const uses = usesOf(props.uses)
  const change = changesOf(props.change)
  const open = openOf(props.open)
  const risks = risksOf(props.risks)
  const untested = untestedOf(props.untested)
  const decisions = decisionsOf(props.decisions)
  if (finding.kind === "read" && questions.kind === "read" && context.kind === "read" && uses.kind === "read" && change.kind === "read" && open.kind === "read" && risks.kind === "read" && untested.kind === "read" && decisions.kind === "read")
    return read({ finding: finding.value, questions: questions.value, context: context.value, uses: uses.value, change: change.value, open: open.value, risks: risks.value, untested: untested.value, decisions: decisions.value })
  const fields: readonly (readonly [string, Read<unknown>])[] = [["finding", finding], ["questions", questions], ["context", context], ["uses", uses], ["change", change], ["open", open], ["risks", risks], ["untested", untested], ["decisions", decisions]]
  return wrong(...fields.flatMap(([field, one]) => reasonsIn(one).map((reason) => `${field}: ${reason}`)))
}

type Said = readonly [where: string, words: string]

const saidIn = (explained: Explained): readonly Said[] => [
  ["the finding", explained.finding.words],
  ...explained.questions.flatMap((one, at): readonly Said[] => [[`question ${at + 1}`, one.question], [`the answer to question ${at + 1}`, one.answer.words]]),
  ...explained.context.map((one, at): Said => [`sentence ${at + 1} of context`, one.words]),
  ...explained.uses.map((one, at): Said => [`row ${at + 1} of uses`, one.words]),
  ...explained.change.flatMap((one, at): readonly Said[] => [[`the before of row ${at + 1} of change`, one.before], [`the after of row ${at + 1} of change`, one.after]]),
  ...explained.open.map((one, at): Said => [`row ${at + 1} of open`, one]),
  ...explained.risks.map((one, at): Said => [`what happens in risk ${at + 1}`, one.happens]),
  ...explained.untested.map((one, at): Said => [`row ${at + 1} of untested`, one]),
  ...explained.decisions.flatMap((one, at): readonly Said[] => [[`decision ${at + 1}`, one.decision], [`why for decision ${at + 1}`, one.why]]),
]

const allWords = (explained: Explained): number => [...saidIn(explained).map(([, words]) => words), ...explained.risks.map((one) => one.who), ...explained.decisions.map((one) => one.recommend)].reduce((sum, words) => sum + wordsIn(words), 0)

const keyOf = (words: string): string => words.trim().toLowerCase()

const twiceWrong = (said: readonly Said[]): readonly string[] =>
  said.flatMap(([where, words], at) => {
    const first = said.findIndex(([, other]) => keyOf(other) === keyOf(words))
    return first === at ? [] : [`${quoted(words)} is said in ${said[first]![0]} and in ${where}: say each thing once`]
  })

const wholeWrong = (explained: Explained): readonly string[] => {
  const total = allWords(explained)
  const long = total > EXPLAIN_WORDS ? [`holds at most ${EXPLAIN_WORDS} words in all, and this one holds ${total}: keep what the person needs to decide`] : []
  return [...twiceWrong(saidIn(explained)), ...long]
}

export const explainedOf = (props: Given): Read<Explained> => {
  const fields = fieldsOf(props)
  if (fields.kind === "wrong") return fields
  const whole = wholeWrong(fields.value)
  return whole.length > 0 ? wrong(...whole) : fields
}

const SHOWN = {
  questions: '[["the question", "its answer in a line", "tested"]]',
  context: '[["one sentence", "read in code"]]',
  uses: '[["one line", "tested"]]',
  change: '[["before", "after", "tested"]]',
  open: '["one line"]',
  risks: '[["who meets it", "what happens to them", "unseen", "assumed"]]',
  untested: '["one line"]',
  decisions: '[["the decision", "what you recommend", "why"]]',
} as const

export const Explain = part({
  name: "Explain",
  description: `Explains one thing to the person so they can decide, in nine fields in this order, each a list, [] when it has nothing, and one row alone still in its own brackets: finding, ["one sentence of what you found", mark]; questions, the person's own, [["question", "its answer in a line", mark]]; context, at most ${CONTEXT_SENTENCES}, [["one sentence", mark]]; uses, what it does for a user, [["one line", mark]]; change, [["before", "after", mark]]; open, what is still open, ["one line", "another"]; risks, [["who meets it", "what happens to them", "seen" or "unseen", mark]]; untested, ["one line"]; decisions, the person's to make, [["the decision", "what you recommend", "why"]]. A mark says how you know the claim: ${MARKS_SAID}. The finding is always given. Each row is one line and one sentence of at most ${LINE_WORDS} words, the finding at most ${FINDING_WORDS}; at most ${EXPLAIN_ROWS} rows a field, ${EXPLAIN_WORDS} words in all, nothing said twice. ${SENTENCE_RULE}; in a script written without spaces a line holds ${UNSPACED_CHARS_PER_WORD} characters for each word.`,
  props: z
    .object({
      finding: given(findingOf, FINDING_SHOWN),
      questions: given(questionsOf, SHOWN.questions),
      context: given(contextOf, SHOWN.context),
      uses: given(usesOf, SHOWN.uses),
      change: given(changesOf, SHOWN.change),
      open: given(openOf, SHOWN.open),
      risks: given(risksOf, SHOWN.risks),
      untested: given(untestedOf, SHOWN.untested),
      decisions: given(decisionsOf, SHOWN.decisions),
    })
    .superRefine((props, context) => {
      const fields = fieldsOf(props)
      if (fields.kind === "read") wholeWrong(fields.value).forEach((message) => context.addIssue({ code: "custom", message }))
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
