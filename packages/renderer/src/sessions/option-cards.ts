
import type { ConversationAnswer, ConversationAskRequest, ConversationQuestionAnswer } from "../../../tend/src/index"

export type OptionCardFacts = {
  readonly letter: string
  readonly title: string
  readonly body?: string
  readonly lean?: boolean
  readonly answer: ConversationAnswer
}

export type QuestionChoiceFacts = {
  readonly value: string
  readonly title: string
  readonly body?: string
}

export type QuestionFacts = {
  readonly id: string
  readonly kind: "select" | "text" | "secret"
  readonly title: string | null
  readonly message: string | null
  readonly placeholder: string
  readonly choices: readonly QuestionChoiceFacts[]
  readonly freeform: boolean
  readonly multiple: boolean
  readonly secret?: { readonly open?: string }
}

export type QuestionDraft = {
  readonly choice?: string
  readonly choices?: readonly string[]
  readonly text?: string
}

export type AskFacts = {
  readonly id: string
  readonly title: string | null
  readonly message: string | null
  readonly cards: readonly OptionCardFacts[]
  readonly composerAnswers: boolean
  readonly freeform: boolean
  readonly placeholder: string
  readonly secret?: { readonly open?: string }
  readonly open?: string
  readonly group?: readonly QuestionFacts[]
  readonly groupSingle?: boolean
}

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"

export const letterOf = (index: number): string => LETTERS[index] ?? String(index + 1)

const titleAndBody = (option: { readonly label: string; readonly description?: string }): { readonly title: string; readonly body?: string } => {
  if (option.description !== undefined && option.description !== "") return { title: option.label, body: option.description }
  const at = option.label.search(/ — |: /)
  if (at === -1) return { title: option.label }
  const separator = option.label.startsWith(" — ", at) ? 3 : 2
  return { title: option.label.slice(0, at), body: option.label.slice(at + separator).trim() }
}

const stringOf = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 ? value : null

export const askOf = (ask: ConversationAskRequest): AskFacts => {
  const asked = {
    id: ask.requestId,
    title: stringOf(ask.title),
    message: stringOf(ask.message),
    placeholder: stringOf(ask.placeholder) ?? "",
    composerAnswers: false,
    freeform: false,
  }
  if (ask.kind === "questions") {
    const group = (ask.questions ?? []).map(questionFactsOf)
    return { ...asked, composerAnswers: group.length === 1 && group[0]!.kind === "text", cards: [], group }
  }
  if (ask.kind === "select" && ask.multiple === true) {
    return {
      ...asked,
      cards: [],
      group: [questionFactsOf({ id: ask.requestId, kind: "select", ...(ask.title === undefined ? {} : { title: ask.title }), ...(ask.message === undefined ? {} : { message: ask.message }), ...(ask.options === undefined ? {} : { options: ask.options }), ...(ask.allowFreeform === true ? { allowFreeform: true } : {}), multiple: true })],
      groupSingle: true,
    }
  }
  if (ask.kind === "select" || ask.kind === "permission") {
    return {
      ...asked,
      ...(ask.kind === "permission" && stringOf(ask.open) !== null ? { open: ask.open! } : {}),
      freeform: ask.kind === "select" && ask.allowFreeform === true,
      cards: (ask.options ?? []).map((option, index) => ({
        letter: letterOf(index),
        ...titleAndBody(option),
        ...(ask.lean !== undefined && ask.lean === option.value ? { lean: true } : {}),
        answer: { kind: "choice", value: option.value },
      })),
    }
  }
  if (ask.kind === "secret") {
    return { ...asked, title: asked.title ?? "Secret", placeholder: "", secret: ask.open === undefined ? {} : { open: ask.open }, cards: [] }
  }
  return {
    ...asked,
    title: asked.title ?? "Your words",
    composerAnswers: true,
    cards: [],
  }
}

export const questionsOf = (ask: ConversationAskRequest): readonly QuestionFacts[] => askOf(ask).group ?? []

const questionFactsOf = (question: {
  readonly id: string
  readonly kind: "select" | "text" | "secret"
  readonly title?: string
  readonly message?: string
  readonly placeholder?: string
  readonly options?: readonly { readonly value: string; readonly label: string; readonly description?: string }[]
  readonly allowFreeform?: boolean
  readonly multiple?: boolean
  readonly open?: string
}): QuestionFacts => {
  const asked = {
    id: question.id,
    kind: question.kind,
    title: stringOf(question.title),
    message: stringOf(question.message),
    placeholder: stringOf(question.placeholder) ?? "",
    choices: [] as readonly QuestionChoiceFacts[],
    freeform: false,
    multiple: false,
  }
  if (question.kind === "secret") return { ...asked, ...(question.open === undefined ? {} : { secret: { open: question.open } }) }
  if (question.kind === "text") return asked
  return {
    ...asked,
    choices: (question.options ?? []).map(option => ({ value: option.value, ...titleAndBody(option) })),
    freeform: question.allowFreeform === true,
    multiple: question.multiple === true,
  }
}

export const leafOf = (question: QuestionFacts, draft: QuestionDraft | undefined): ConversationQuestionAnswer | null => {
  if (draft === undefined) return null
  if (question.kind === "text" || question.kind === "secret") {
    return draft.text === undefined || draft.text === "" ? null : { kind: "text", text: draft.text }
  }
  if (question.multiple) {
    const values = draft.choices ?? []
    if (values.length > 0) return { kind: "choices", values: [...values] }
    if (question.freeform && draft.text !== undefined && draft.text !== "") return { kind: "text", text: draft.text }
    return null
  }
  if (draft.choice !== undefined) return { kind: "choice", value: draft.choice }
  if (question.freeform && draft.text !== undefined && draft.text !== "") return { kind: "text", text: draft.text }
  return null
}

export const answerOfQuestions = (
  questions: readonly QuestionFacts[],
  drafts: Readonly<Record<string, QuestionDraft>>,
  single: boolean,
): ConversationAnswer | null => {
  if (single) return questions[0] === undefined ? null : leafOf(questions[0], drafts[questions[0].id])
  const answers: { questionId: string; answer: ConversationQuestionAnswer }[] = []
  for (const question of questions) {
    const answer = leafOf(question, drafts[question.id])
    if (answer === null) return null
    answers.push({ questionId: question.id, answer })
  }
  return { kind: "answers", answers }
}


export const nextCardOf = (key: string, focused: number | null, count: number): number | null => {
  if (count === 0) return null
  if (key === "ArrowDown") return focused === null ? 0 : (focused + 1) % count
  if (key === "ArrowUp") return focused === null ? count - 1 : (focused - 1 + count) % count
  if (/^[a-zA-Z]$/.test(key)) {
    const index = LETTERS.indexOf(key.toUpperCase())
    return index !== -1 && index < count ? index : null
  }
  return null
}
