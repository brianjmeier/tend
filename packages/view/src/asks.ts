import type { Ask, AskReply, Question, RoleId, TendyId } from "../../protocol/src/index"
import { HOME_NAME, homeOf, paletteOf, type AskOptionView, type AskQuestionView, type AskView, type AskWho, type BoxAnswer, type Data, type Palette, type Tendy } from "./index"
import { ageOf } from "./age"
import { isAboutKept, isWaiting } from "./waiting"

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"

export const letterOf = (index: number): string => LETTERS[index] ?? String(index + 1)

const roleName = (data: Data, id: RoleId): string => data.roles.find((role) => role.id === id)?.name ?? id

const paletteFor = (data: Data, id: RoleId): Palette => {
  const role = data.roles.find((one) => one.id === id)
  return role === undefined ? "home" : paletteOf(role)
}

const placeOf = (data: Data, tendy: Tendy): string => {
  const home = homeOf(data)
  if (tendy.parent === null || tendy.parent === home?.id) return HOME_NAME
  return data.tendies.find((one) => one.id === tendy.parent)?.name ?? tendy.parent
}

export const askWhoOf = (data: Data, tendy: Tendy): AskWho => ({ id: tendy.id, name: tendy.name, role: roleName(data, tendy.role), palette: paletteFor(data, tendy.role), garden: placeOf(data, tendy) })

const optionView = (option: Question["options"][number], index: number): AskOptionView => ({ key: letterOf(index), label: option.label, consequence: option.consequence, lean: option.lean })

const questionView = (ask: Ask, question: Question, index: number): AskQuestionView => ({
  key: `${ask.id}-${index}`,
  words: question.question,
  options: ask.field.kind === "choice" ? question.options.map(optionView) : [],
  several: question.several,
  ownWords: question.ownWords,
})

const sendsOnPick = (ask: Ask): boolean => {
  const [only] = ask.questions
  return ask.questions.length === 1 && only !== undefined && !only.several && only.ownWords === "none" && only.options.length > 0
}

const titleOf = (ask: Ask): string => (ask.askedBy === "program" ? ask.context : (ask.questions[0]?.question ?? ask.context))

const whyOf = (ask: Ask): string | null => (ask.context === titleOf(ask) || ask.context.trim() === "" ? null : ask.context)

const firstLine = (words: string): string => words.split("\n")[0] ?? ""

const COUNTED = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine"]

const moreWords = (more: number): string => `And ${COUNTED[more - 1] ?? String(more)} more ${more === 1 ? "question" : "questions"}.`

export const turnOpen = (data: Data, tendy: TendyId): boolean => {
  const state = data.tendies.find((one) => one.id === tendy)?.state
  if (state?.kind === "working") return true
  return state?.kind === "waitingOnYou" && data.asks.some((ask) => ask.id === state.ask && ask.askedBy === "program")
}

export const askLineOf = (ask: Ask): string => {
  const [first, ...rest] = ask.questions
  if (first === undefined) return firstLine(ask.context)
  return rest.length === 0 ? firstLine(first.question) : `${firstLine(first.question)} ${moreWords(rest.length)}`
}

const waitsFor = (data: Data, ask: Ask): string | null =>
  data.waiting.find((call) => isWaiting(call) && (call.procedure === "asks.answer" || call.procedure === "asks.dismiss") && isAboutKept(call, "ask", ask.id))?.machine ?? null

export const HOLDS_UP_NOT_SAID = "not said"

const holdsUpOf = (ask: Ask): string | null => (ask.askedBy === "program" ? null : (ask.holdsUp ?? HOLDS_UP_NOT_SAID))

const changedOf = (ask: Ask, now: number): string | null => {
  const last = ask.changes.at(-1)
  return last === undefined ? null : `Changed ${ageOf(last.at, now)} ago: ${last.why}`
}

export const askViewOf = (data: Data, tendy: Tendy, ask: Ask, now: number): AskView => ({
  key: ask.id,
  ask: ask.id,
  who: askWhoOf(data, tendy),
  at: ageOf(ask.raisedAt, now),
  version: ask.version,
  holdsUp: holdsUpOf(ask),
  changed: changedOf(ask, now),
  overdue: ask.overdue ? `Past its time by ${ageOf(ask.answerBy, now)}, and still waiting` : null,
  title: titleOf(ask),
  line: askLineOf(ask),
  why: whyOf(ask),
  questions: ask.questions.map((question, index) => questionView(ask, question, index)),
  sendsOnPick: sendsOnPick(ask),
  dismiss: ask.askedBy === "program" ? { kind: "dismiss", ask: ask.id } : null,
  open: { kind: "open", subject: { kind: "tendy", tendy: tendy.id } },
  argument: ask.argument.kind === "page" ? { kind: "open", subject: { kind: "tendy", tendy: tendy.id } } : null,
  waitsFor: waitsFor(data, ask),
  wentAheadOn: ask.wait.kind === "assumption" ? ask.wait.assumption : null,
})

export const tendyAsks = (data: Data, tendy: TendyId, now: number): readonly AskView[] => {
  const found = data.tendies.find((one) => one.id === tendy)
  if (found === undefined) return []
  return data.asks.filter((ask) => ask.from === tendy).map((ask) => askViewOf(data, found, ask, now))
}

export type Chosen = { readonly picked: readonly string[]; readonly words: string }

export const NOTHING_CHOSEN: Chosen = { picked: [], words: "" }

const replyOf = (question: AskQuestionView, chosen: Chosen): AskReply | null => {
  if (question.ownWords !== "none" && chosen.words.trim() !== "") return { kind: "words", words: chosen.words }
  if (chosen.picked.length > 0) return { kind: "picked", labels: chosen.picked }
  return null
}

export const repliesOf = (view: AskView, chosen: readonly Chosen[]): readonly AskReply[] | null => {
  if (view.questions.length === 0) return null
  const replies = view.questions.map((question, index) => replyOf(question, chosen[index] ?? NOTHING_CHOSEN))
  return replies.every((reply): reply is AskReply => reply !== null) ? replies : null
}

export const chose = (question: AskQuestionView, chosen: Chosen, label: string): Chosen => {
  if (!question.several) return { picked: [label], words: "" }
  const picked = chosen.picked.includes(label) ? chosen.picked.filter((one) => one !== label) : [...chosen.picked, label]
  return { picked, words: chosen.words }
}

export const boxAnswerOf = (data: Data, tendy: TendyId): BoxAnswer | null => {
  const open = data.asks.filter((ask) => ask.from === tendy && ask.askedBy === "program")
  const [only] = open
  if (open.length !== 1 || only === undefined) return null
  const [question] = only.questions
  if (only.questions.length !== 1 || question === undefined || question.ownWords !== "shown") return null
  return { ask: only.id, version: only.version, placeholder: `Enter answers “${question.question}”…` }
}
