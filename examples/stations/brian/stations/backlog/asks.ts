
import type { AskAdapter } from "./lib/asks-actions"
import { CONFIRM_OPTIONS, isAbout, isOpen, isTo, type Ask, type AskAnswer, type AskKind, type Party } from "./lib/asks"
import type { Subject } from "./memory"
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

const isToYou = isTo("you")

export const askOnTicket = (asks: readonly Ask[], ticketId: string): Ask | null =>
  asks.filter(isOpen).filter(isToYou).find(isAbout({ kind: "ticket", id: ticketId })) ?? null

export const waitOnTicket = (asks: readonly Ask[], ticketId: string): Ask | null =>
  asks.filter(isOpen).filter(isTo("ticket")).find((ask) => (ask.to as { id: string }).id === ticketId) ?? null

export const withAsks = (subjects: readonly Subject[], asks: readonly Ask[]): Subject[] =>
  subjects.map((subject) => {
    const standing = askOnTicket(asks, subject.ticket.id)
    return { ...subject, memory: { ...subject.memory, question: standing === null ? null : { text: standing.question, options: CHOICES[standing.kind](standing.options).map((label) => ({ label, consequence: "", press: null, guidance: null })) } } }
  })
