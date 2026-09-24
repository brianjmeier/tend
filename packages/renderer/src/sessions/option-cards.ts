/**
 * An ask as OPTION CARDS (h3): the card IS the answer. A `select` and a
 * `permission` list their options as cards lettered A, B, C… (ordinals,
 * never the program's own labels); a `text` has no cards — the composer
 * answers it; a `secret` has its own masked field. Free text always rides
 * the composer. With the transcript focused ↑↓ move between cards, ↵
 * answers, a letter jumps to its card. Pure; the renderer draws what this
 * decides, from Tend's ask alone — no program's dialog names.
 */

import type { ConversationAnswer, ConversationAskRequest, ConversationQuestionAnswer } from "../../../tend/src/index"

export type OptionCardFacts = {
  readonly letter: string
  readonly title: string
  readonly body?: string
  readonly lean?: boolean
  /** What `sessions.respond` carries when this card is pressed. */
  readonly answer: ConversationAnswer
}

/** One option as a question's own answerable choice: its exact value, and
 *  the display title/body the label splits into. */
export type QuestionChoiceFacts = {
  readonly value: string
  readonly title: string
  readonly body?: string
}

/** One question of a `questions` ask (or a single select that takes
 *  several), as the group form draws it: the exact options the person
 *  chooses among, whether words or several are taken, and a secret's
 *  address. Identity is the values, never a label. */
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

/** What the person has entered for one question. */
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
  /** The composer's Enter answers this ask (a text ask) rather than
   *  prompting the agent. */
  readonly composerAnswers: boolean
  /** A select that also takes free text: the words in the composer choose
   *  its custom mode. The words stay in the composer for explicit review
   *  and submission to a later text ask. Never a card or automatic send. */
  readonly freeform: boolean
  /** A text ask's placeholder — the program's hint for the words. */
  readonly placeholder: string
  /** A secret: answered by its own masked field, never the composer;
   *  `open` is the address the answering device opens on the way (a
   *  sign-in page whose code is the answer). */
  readonly secret?: { readonly open?: string }
  /** A permission's address — an MCP server's URL elicitation — opened
   *  only on the person's explicit press, never on arrival (C7). */
  readonly open?: string
  /** A `questions` ask, or a single select that takes several: every
   *  question whole, in the program's order, each answered on its own. The
   *  composer never answers one of these. */
  readonly group?: readonly QuestionFacts[]
  /** Whether the group answers a single ask (one leaf) or a whole group
   *  (`answers`). */
  readonly groupSingle?: boolean
}

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"

export const letterOf = (index: number): string => LETTERS[index] ?? String(index + 1)

/** `Emit only — pred-eng emits…` splits into a title and a body on the
 *  first ` — ` or `: `; a plain option is the title alone; an option with a
 *  description of its own keeps the description as the body. */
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
  if (ask.kind === "questions") return { ...asked, cards: [], group: (ask.questions ?? []).map(questionFactsOf) }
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

/** The group a `questions` ask — or a single select that takes several —
 *  draws, in the program's order; empty for a single ask. */
export const questionsOf = (ask: ConversationAskRequest): readonly QuestionFacts[] => askOf(ask).group ?? []

/** One question as the group form draws it. Takes the request's own question
 *  shape or a glance's; a label with a description of its own keeps it as
 *  the choice's body. */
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

/** The leaf one question takes from what the person entered, or null while
 *  it is not yet answerable. The value is the exact option value, never a
 *  label. A select that takes several answers with either its exact values
 *  or the person's own words — never both. */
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

/** The whole answer for the group form: the single ask's leaf where the
 *  form answers one multiple select, else one leaf per question in the
 *  program's own order. Null while any question is unanswered. */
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

/* ——— the keyboard model: one focused card among the ask's cards ——— */

/** ↑↓ move (wrapping); a letter jumps; anything else leaves it alone. */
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
