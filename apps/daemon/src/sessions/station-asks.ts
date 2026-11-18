import { messageOf, speakably } from "../../../../packages/protocol/src/errors"
import {
  ASK_NO_PAGE,
  ASK_OPTIONS_MAX,
  askHoldsSecret,
  type SessionAsk,
  type SessionAskInput,
} from "../../../../packages/protocol/src/session-ask"
import type { StationAskRequest } from "../../../../packages/tend/src/handle"
import type { AskAnswerHandler, SessionAsks } from "./session-asks"

export const ASK_ANSWERED_PRIVATELY_WORDS = "Answered; the value went to its station only."
export const STATION_STOPPED_WAITING = "Closed: its station had stopped waiting, so the answer went nowhere. Ask again."

export type StationAsks = {
  raise(sessionId: string, stationId: string, request: StationAskRequest, alive: () => boolean): Promise<SessionAsk>
  closed(asks: readonly SessionAsk[], why: string): void
  handler: AskAnswerHandler
}

type Waiter = Pick<StationAskRequest, "answer" | "answered" | "closed"> & { readonly alive: () => boolean }

const words = (value: unknown, name: string): string =>
  typeof value === "string" && value.trim() !== "" ? value : speakably(`${name} must be words.`)

const inputOf = (request: StationAskRequest): SessionAskInput => {
  const options = request.answer.kind === "words" ? request.answer.options : []
  if (options.length > ASK_OPTIONS_MAX) speakably(`A question offers at most ${ASK_OPTIONS_MAX} options.`)
  return {
    context: words(request.context, "context"),
    about: null,
    questions: [{
      question: words(request.question, "The question"),
      options: options.map((option) => ({ label: words(option.label, "An option's label"), consequence: words(option.consequence, "An option's consequence") })),
      answer: { kind: request.answer.kind },
    }],
    wait: { waits: true },
    reliesOn: [],
  }
}

/** Asks a station raised for its own code: the answer goes to the waiter the
 *  station handed in, and the session hears only the words it answers. */
export const createStationAsks = (options: {
  readonly asks: Pick<SessionAsks, "raise">
  readonly mailed: AskAnswerHandler
}): StationAsks => {
  const waiting = new Map<string, Waiter>()

  const live = (askId: string): Waiter | undefined => {
    const waiter = waiting.get(askId)
    if (waiter === undefined || waiter.alive()) return waiter
    waiting.delete(askId)
    return undefined
  }

  const raise: StationAsks["raise"] = async (sessionId, stationId, request, alive) => {
    const ask = await options.asks.raise(sessionId, { kind: "station", stationId }, inputOf(request))
    waiting.set(ask.id, { answer: request.answer, answered: request.answered, closed: request.closed, alive })
    return ask
  }

  const closed: StationAsks["closed"] = (asks, why) => {
    for (const ask of asks) {
      const waiter = ask.answer === null ? waiting.get(ask.id) : undefined
      if (waiter === undefined) continue
      waiting.delete(ask.id)
      waiter.closed(why)
    }
  }

  const handler: AskAnswerHandler = {
    secretWords: ASK_ANSWERED_PRIVATELY_WORDS,
    accepts: (ask, values, answeredBy) => options.mailed.accepts(ask, values, answeredBy),
    open: async (_sessionId, ask) => {
      const waiter = ask.answer === null ? live(ask.id) : undefined
      if (waiter === undefined || waiter.answer.kind !== "secret") return speakably(ASK_NO_PAGE)
      return { url: await waiter.answer.open() }
    },
    deliver: async (answered) => {
      const waiter = live(answered.ask.id)
      if (waiter === undefined) {
        if (!askHoldsSecret(answered.ask)) return options.mailed.deliver(answered)
        return options.mailed.deliver({ ...answered, values: [STATION_STOPPED_WAITING] })
      }
      const heard = await waiter.answered(answered.values[0]!).catch((error: unknown) => speakably(messageOf(error)))
      waiting.delete(answered.ask.id)
      await options.mailed.deliver({ ...answered, values: [heard] })
    },
  }

  return { raise, closed, handler }
}
