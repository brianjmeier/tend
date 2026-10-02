// asks.ts — the ticket adapter for lib/asks: a question goes onto the ticket as a comment, the next comment answers it, and a ticket's row reads `Asks you` off the record. Imports memory, sources/contract, lib/asks and lib/asks-actions (a type). The mount is station.ts's: `askActions({record, adapters: {ticket: ticketAdapter(post)}})`, `ticketAnswers` on every read, `withAsks` in the store's build.

import type { AskAdapter } from "./lib/asks-actions"
import { CONFIRM_OPTIONS, isAbout, isOpen, isTo, type Ask, type AskAnswer, type AskKind, type Party } from "./lib/asks"
import type { Subject } from "./memory"
import type { Ticket, TicketComment } from "./sources/contract"

/** The choices a question lists on the ticket, by kind: a select's own, Yes and No for a confirm, none for words. */
const CHOICES: Readonly<Record<AskKind, (options: readonly string[]) => readonly string[]>> = {
  text: () => [],
  select: (options) => options,
  confirm: () => CONFIRM_OPTIONS,
}

/** The question as the ticket reads it: who asks, what, and the choices when it is one. */
export const questionComment = (ask: Pick<Ask, "question" | "kind" | "options">, asker: string): string =>
  [`Question from ${asker}: ${ask.question}`, ...CHOICES[ask.kind](ask.options).map((option) => `- ${option}`)].join("\n")

/** Posts the question through `post` — the source's `comment`, or under Spec's ask mode the desk's proposal seam — and keeps the posted comment's id on the recipient when the source answers one, so the reply is told from the question. */
export const ticketAdapter = (post: (id: string, text: string) => Promise<string | void>): AskAdapter => ({
  deliver: async (ask, words) => {
    if (ask.to.kind !== "ticket") throw new Error(`The ticket adapter delivers to a ticket, not to ${ask.to.kind}.`)
    const comment = await post(ask.to.id, questionComment(ask, words.asker))
    return typeof comment === "string" ? { ...ask.to, comment } : ask.to
  },
})

const isAfter = (comment: TicketComment, ask: Ask): boolean => comment.at > ask.askedAt
const isNotTheQuestion = (comment: TicketComment, ask: Ask): boolean => ask.to.kind !== "ticket" || ask.to.comment !== comment.id

/** The first comment after the question that is not the question: the ticket's answer, as the record takes it. Null while none has landed. */
export const answerFrom = (ask: Ask, comments: readonly TicketComment[]): ({ by: Party } & Pick<AskAnswer, "value" | "confirmed">) | null => {
  if (ask.to.kind !== "ticket") return null
  const reply = comments.find((comment) => isAfter(comment, ask) && isNotTheQuestion(comment, ask))
  if (reply === undefined) return null
  return { by: { kind: "ticket", id: ask.to.id }, value: reply.body, confirmed: null }
}

/** Every open ask on a ticket the read now answers — settled by the store through `settleAndDeliver`, so a comment posted while the daemon slept still answers. */
export const ticketAnswers = (asks: readonly Ask[], tickets: readonly Ticket[]): Array<{ id: string; answer: { by: Party } & Pick<AskAnswer, "value" | "confirmed"> }> => {
  const byId = new Map(tickets.map((ticket) => [ticket.id, ticket]))
  return asks.filter(isOpen).filter(isTo("ticket")).flatMap((ask) => {
    const ticket = byId.get((ask.to as { id: string }).id)
    const answer = ticket === undefined ? null : answerFrom(ask, ticket.comments ?? [])
    return answer === null ? [] : [{ id: ask.id, answer }]
  })
}

const isToYou = isTo("you")

/** The open ask to Brian about a ticket — what its row says `Asks you · …` for and answers through `AskAnswer` with the record's `shapeOf`. */
export const askOnTicket = (asks: readonly Ask[], ticketId: string): Ask | null =>
  asks.filter(isOpen).filter(isToYou).find(isAbout({ kind: "ticket", id: ticketId })) ?? null

/** The open ask a session raised on a ticket and waits for — the crew strip's `Asked on THE-1`. */
export const waitOnTicket = (asks: readonly Ask[], ticketId: string): Ask | null =>
  asks.filter(isOpen).filter(isTo("ticket")).find((ask) => (ask.to as { id: string }).id === ticketId) ?? null

/** The subjects with the record folded in: `memory.question` is the open ask to Brian about the ticket, so `hasNoOpenQuestion` and the `Asks you` situation read the record without knowing it. The Backlog files no `question` report; this is the only way the word gets there. */
export const withAsks = (subjects: readonly Subject[], asks: readonly Ask[]): Subject[] =>
  subjects.map((subject) => {
    const standing = askOnTicket(asks, subject.ticket.id)
    return { ...subject, memory: { ...subject.memory, question: standing === null ? null : { text: standing.question, options: [] } } }
  })
