import {
  ASK_SIGNED_IN_WORDS,
  askAnswerValuesOf,
  askHoldsSecret,
  askInputOf,
  keptAsks,
  type AskRaiser,
  type SessionAsk,
  type SessionAskInput,
} from "../../../../packages/protocol/src/session-ask"
import { speakably } from "../../../../packages/protocol/src/errors"
import type { SessionRecord } from "../state/state-document"
import type { SessionAskAnswer } from "../../../../packages/tend/src/index"

export type AskAnswerHandler = {
  accepts(ask: SessionAsk, values: readonly string[]): void
  deliver(answered: { readonly sessionId: string; readonly ask: SessionAsk; readonly values: readonly string[] }): Promise<void>
}

export type AskAnswerHandlers = { readonly [Kind in AskRaiser["kind"]]: AskAnswerHandler }

export const askUnhandled = (kind: AskRaiser["kind"]): AskAnswerHandler => ({
  accepts: () => speakably(`No handler answers asks raised by ${kind} yet.`),
  deliver: async () => speakably(`No handler answers asks raised by ${kind} yet.`),
})

export const askAnswerBody = (ask: SessionAsk, values: readonly string[]): string => {
  const lines = ask.questions.map((entry, index) => `${index + 1}. ${entry.question} → ${values[index]}`)
  const assumed = ask.wait.waits ? [] : [`You went on assuming: ${ask.wait.assumption}.`]
  return [
    `[tend answer] ${ask.id} — asked ${ask.askedAt.slice(11, 16)} UTC, while: ${ask.context}`,
    ...lines,
    ...assumed,
    "Check the work since then that relied on this, redo what the answer changes, and say what changed.",
  ].join("\n")
}

export const askAnswerRequestId = (ask: SessionAsk): string => `ask-answer-${ask.id.replaceAll(":", "-")}`

export type SessionAsks = {
  raise(sessionId: string, raisedBy: AskRaiser, input: SessionAskInput): Promise<SessionAsk>
  askAsAgent(sessionId: string, input: Record<string, unknown>): Promise<SessionAskAnswer>
  answer(sessionId: string, askId: string, values: unknown): Promise<void>
  close(sessionId: string, askId: string, values: readonly string[]): Promise<void>
}

export type SessionAsksOptions = {
  read(sessionId: string): SessionRecord
  patch(sessionId: string, change: (session: SessionRecord) => SessionRecord): Promise<void>
  now(): string
  mintId(): string
  redraw(sessionId: string, reveal: boolean): Promise<void>
  handlers: AskAnswerHandlers
}

const refuse = (detail: string): never => speakably(detail)

const sameValues = (left: readonly string[], right: readonly string[]): boolean =>
  left.length === right.length && left.every((value, index) => value === right[index])

const findAsk = (session: SessionRecord, askId: string): SessionAsk =>
  session.asks.find((candidate) => candidate.id === askId) ?? refuse("That question is no longer open.")

export const createSessionAsks = (options: SessionAsksOptions): SessionAsks => {
  const replaceAsk = (session: SessionRecord, next: SessionAsk): SessionRecord => ({
    ...session,
    asks: session.asks.map((candidate) => (candidate.id === next.id ? next : candidate)),
  })

  const settle = async (sessionId: string, askId: string, values: readonly string[]): Promise<void> => {
    await options.patch(sessionId, (session) => {
      const ask = findAsk(session, askId)
      if (ask.answer !== null) {
        if (!sameValues(ask.answer.values, values)) refuse("That question was already answered with other words.")
        return session
      }
      const answered: SessionAsk = { ...ask, answer: { at: options.now(), values, delivery: { kind: "pending" } } }
      return { ...session, asks: keptAsks(session.asks.map((candidate) => (candidate.id === askId ? answered : candidate))) }
    })
    await options.redraw(sessionId, false)
  }

  const record = async (sessionId: string, askId: string, delivery: NonNullable<SessionAsk["answer"]>["delivery"]): Promise<void> => {
    await options.patch(sessionId, (session) => {
      const ask = findAsk(session, askId)
      if (ask.answer === null) return session
      const next = replaceAsk(session, { ...ask, answer: { ...ask.answer, delivery } })
      return { ...next, asks: keptAsks(next.asks) }
    })
    await options.redraw(sessionId, false)
  }

  const raise = async (sessionId: string, raisedBy: AskRaiser, input: SessionAskInput): Promise<SessionAsk> => {
    options.read(sessionId)
    const ask: SessionAsk = {
      id: `ask:${options.mintId()}`,
      askedAt: options.now(),
      raisedBy,
      context: input.context,
      questions: input.questions,
      wait: input.wait,
      answer: null,
    }
    await options.patch(sessionId, (session) => ({ ...session, asks: keptAsks([...session.asks, ask]) }))
    await options.redraw(sessionId, true)
    return ask
  }

  const askAsAgent = async (sessionId: string, input: Record<string, unknown>): Promise<SessionAskAnswer> => {
    const ask = await raise(sessionId, { kind: "agent" }, askInputOf(input, refuse))
    const message = ask.wait.waits
      ? `Asked (${ask.id}). Finish what does not depend on the answer, then end your turn. The answer arrives as a message.`
      : `Asked (${ask.id}). Go on assuming: ${ask.wait.assumption}. When the answer arrives, check the work that relied on it.`
    return { ask: ask.id, message }
  }

  const close = async (sessionId: string, askId: string, values: readonly string[]): Promise<void> => {
    await settle(sessionId, askId, values)
    await record(sessionId, askId, { kind: "delivered", at: options.now() })
  }

  const answerSecret = async (sessionId: string, ask: SessionAsk, values: readonly string[]): Promise<void> => {
    if (ask.answer !== null) return
    const handler = options.handlers[ask.raisedBy.kind]
    handler.accepts(ask, values)
    await handler.deliver({ sessionId, ask, values })
    await close(sessionId, ask.id, [ASK_SIGNED_IN_WORDS])
  }

  const answer = async (sessionId: string, askId: string, input: unknown): Promise<void> => {
    const ask = findAsk(options.read(sessionId), askId)
    const values = askAnswerValuesOf(ask, input, refuse)
    if (askHoldsSecret(ask)) return answerSecret(sessionId, ask, values)
    const handler = options.handlers[ask.raisedBy.kind]
    if (ask.answer !== null && !sameValues(ask.answer.values, values)) refuse("That question was already answered with other words.")
    if (ask.answer !== null && ask.answer.delivery.kind === "delivered") return
    handler.accepts(ask, values)
    await settle(sessionId, askId, values)
    try {
      await handler.deliver({ sessionId, ask, values })
    } catch (error) {
      await record(sessionId, askId, { kind: "failed", detail: error instanceof Error ? error.message : String(error) })
      throw error
    }
    await record(sessionId, askId, { kind: "delivered", at: options.now() })
  }

  return { raise, askAsAgent, answer, close }
}
