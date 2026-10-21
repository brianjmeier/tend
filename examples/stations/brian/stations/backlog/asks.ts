
import type { AskAdapter } from "./lib/asks-actions"
import type { SessionAsk } from "tend"

import { CONFIRM_OPTIONS, isOpen, isTo, type Ask, type AskAnswer, type AskKind, type Party } from "./lib/asks"
import type { AskedQuestion, Subject } from "./memory"
import type { Ticket, TicketComment } from "./sources/contract"

const CHOICES: Readonly<Record<AskKind, (options: readonly string[]) => readonly string[]>> = {
  text: () => [],
  select: (options) => options,
  confirm: () => CONFIRM_OPTIONS,
}

export const questionComment = (ask: Pick<Ask, "question" | "kind" | "options">, asker: string): string =>
  [`Question from ${asker}: ${ask.question}`, ...CHOICES[ask.kind](ask.options).map((option) => `- ${option}`)].join("\n")

export const ticketAdapter = (post: (id: string, text: string) => Promise<string | void>): AskAdapter => ({
  deliver: async (ask, words) => {
    if (ask.to.kind !== "ticket") throw new Error(`The ticket adapter delivers to a ticket, not to ${ask.to.kind}.`)
    const comment = await post(ask.to.id, questionComment(ask, words.asker))
    return typeof comment === "string" ? { ...ask.to, comment } : ask.to
  },
})

export const slackAdapter = (post: (id: string, text: string) => Promise<string | void>): AskAdapter => ({
  deliver: async (ask, words) => {
    if (ask.about?.kind !== "ticket" || words.link === null) return
    await post(ask.about.id, `Asked in Slack: ${words.link}`)
  },
})

const isAfter = (comment: TicketComment, ask: Ask): boolean => comment.at > ask.askedAt
const isNotTheQuestion = (comment: TicketComment, ask: Ask): boolean => ask.to.kind !== "ticket" || ask.to.comment !== comment.id

export const answerFrom = (ask: Ask, comments: readonly TicketComment[]): ({ by: Party } & Pick<AskAnswer, "value" | "confirmed">) | null => {
  if (ask.to.kind !== "ticket") return null
  const reply = comments.find((comment) => isAfter(comment, ask) && isNotTheQuestion(comment, ask))
  if (reply === undefined) return null
  return { by: { kind: "ticket", id: ask.to.id }, value: reply.body, confirmed: null }
}

export const ticketAnswers = (asks: readonly Ask[], tickets: readonly Ticket[]): Array<{ id: string; answer: { by: Party } & Pick<AskAnswer, "value" | "confirmed"> }> => {
  const byId = new Map(tickets.map((ticket) => [ticket.id, ticket]))
  return asks.filter(isOpen).filter(isTo("ticket")).flatMap((ask) => {
    const ticket = byId.get((ask.to as { id: string }).id)
    const answer = ticket === undefined ? null : answerFrom(ask, ticket.comments ?? [])
    return answer === null ? [] : [{ id: ask.id, answer }]
  })
}

export const waitOnTicket = (asks: readonly Ask[], ticketId: string): Ask | null =>
  asks.filter(isOpen).filter(isTo("ticket")).find((ask) => (ask.to as { id: string }).id === ticketId) ?? null

export type SessionAsks = ReadonlyMap<string, readonly SessionAsk[]>

const openQuestionsOf = (asks: readonly SessionAsk[]): AskedQuestion[] =>
  asks.filter((ask) => ask.answer === null).flatMap((ask) =>
    ask.questions.map((question) => ({ text: question.question, options: question.options.map(({ label, consequence }) => ({ label, consequence })) })))

export const withAsks = (subjects: readonly Subject[], asked: SessionAsks): Subject[] =>
  subjects.map((subject) => {
    const session = subject.memory.sessions.spec
    const questions = session === undefined ? [] : openQuestionsOf(asked.get(session.id) ?? [])
    const first = questions[0]
    const question = first === undefined ? null : { text: first.text, options: first.options.map((option) => ({ ...option, press: null, guidance: null })), by: "agent" as const }
    const memory = { ...subject.memory, question }
    if (session === undefined || first === undefined) return { ...subject, memory }
    return { ...subject, memory, asked: { session: session.id, questions } }
  })
