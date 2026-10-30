import {
  ASK_PERSON_ONLY,
  ASK_SIGNED_IN_WORDS,
  askAnswerValuesOf,
  askDraftable,
  askHoldsSecret,
  askFolded,
  askInputOf,
  askUnfolded,
  keptAsks,
  longAskTexts,
  type AskAnswerer,
  type AskCloser,
  type AskRaiser,
  type AskText,
  type SessionAsk,
  type SessionAskInput,
} from "../../../../packages/protocol/src/session-ask"
import { withoutAnswerDraft } from "../../../../packages/boards/src/board-comments"
import type { TendUploadedFile } from "../../../../packages/protocol/src/client"
import { speakably } from "../../../../packages/protocol/src/errors"
import type { SessionRecord } from "../state/state-document"
import type { SessionAskAnswer } from "../../../../packages/tend/src/index"

export type AskAnswerHandler = {
  accepts(ask: SessionAsk, values: readonly string[], answeredBy: string | null): void
  deliver(answered: {
    readonly sessionId: string
    readonly ask: SessionAsk
    readonly values: readonly string[]
    readonly by: AskAnswerer
  }): Promise<void>
}

export type AskAnswerHandlers = { readonly [Kind in AskRaiser["kind"]]: AskAnswerHandler }

export const askUnhandled = (kind: AskRaiser["kind"]): AskAnswerHandler => ({
  accepts: () => speakably(`No handler answers asks raised by ${kind} yet.`),
  deliver: async () => speakably(`No handler answers asks raised by ${kind} yet.`),
})

const byLines = (by: AskAnswerer): string[] => {
  if (by.kind === "session") return [`Answered by ${by.name} for the person.`]
  if (by.kind === "closed" && by.closedBy !== null) return [`Answered elsewhere; ${by.closedBy.callsign} passed it on.`]
  return []
}

export const askAnswerBody = (ask: SessionAsk, values: readonly string[], answeredBy: AskAnswerer): string => {
  const header = `[tend answer] ${ask.id} — asked ${ask.askedAt.slice(11, 16)} UTC, while: ${ask.context}`
  const assumed = ask.wait.waits ? [] : [`You went on assuming: ${ask.wait.assumption}.`]
  if (answeredBy.kind === "closed" && !answeredBy.elsewhere) return [header, `Closed by ${answeredBy.closedBy?.callsign ?? "Tend"}: ${answeredBy.why}`, ...assumed].join("\n")
  const lines = ask.questions.map((entry, index) => `${index + 1}. ${entry.question} → ${values[index]}`)
  const by = byLines(answeredBy)
  const reliesOn = ask.reliesOn ?? []
  const recheck = reliesOn.length === 0
    ? ["Check the work since then that relied on this, redo what the answer changes, and say what changed."]
    : ["Recheck:", ...reliesOn.map((entry) => `- ${entry}`), "Redo what the answer changes, and say what changed."]
  return [
    header,
    ...lines,
    ...assumed,
    ...by,
    ...recheck,
  ].join("\n")
}

export const askAnswerRequestId = (ask: SessionAsk): string => `ask-answer-${ask.id.replaceAll(":", "-")}`

export const ASK_SENT_AT_ONCE = "A sign-in question is sent at once, never drafted; answer it with its own Answer."

/** An answer ready to go out with the board's Send: the letter's words
 *  and the ask as it stands once delivered. */
export type PreparedAnswer = { readonly ask: string; readonly body: string; readonly answered: SessionAsk }

/** The open ask a person may draft an answer to, with the values checked. */
export const draftableAnswer = (session: SessionRecord, askId: string, input: unknown): { readonly ask: SessionAsk; readonly values: readonly string[] } => {
  const ask = findAsk(session, askId)
  if (ask.answer !== null) refuse("That question is no longer open.")
  if (!askDraftable(ask)) refuse(ASK_SENT_AT_ONCE)
  return { ask, values: askAnswerValuesOf(ask, input, refuse) }
}

/** The session with any drafted answer to the ask taken off its boards. */
export const withoutAnswerDraftFor = (session: SessionRecord, askId: string): SessionRecord => {
  const run = session.run
  if (run?.kind !== "conversation" || run.boards === undefined) return session
  const boards = run.boards
  const kept = Object.entries(boards).map(([id, board]) => [id, withoutAnswerDraft(board, askId)] as const)
  if (kept.every(([id, board]) => board === boards[id])) return session
  const next: typeof run = { ...run, boards: Object.fromEntries(kept) }
  return { ...session, run: next } as SessionRecord
}

export type SessionAsks = {
  raise(sessionId: string, raisedBy: AskRaiser, input: SessionAskInput): Promise<SessionAsk>
  askAsAgent(sessionId: string, input: Record<string, unknown>): Promise<SessionAskAnswer>
  answer(sessionId: string, askId: string, values: unknown, by: AskAnswerer): Promise<void>
  prepare(sessionId: string, drafts: readonly { readonly ask: string; readonly values: readonly string[] }[], at: string): Promise<readonly PreparedAnswer[]>
  redraw(sessionId: string): Promise<void>
  close(sessionId: string, askId: string, values: readonly string[]): Promise<void>
  withdraw(sessionId: string, askId: string, by: AskRaiser, why: string, answeredElsewhere: string | null): Promise<void>
  closeBy(sessionId: string, askId: string, closer: AskCloser, why: string, answeredElsewhere: string | null): Promise<void>
}

/** Where the full text of a long ask field is kept: a text file on the
 *  session's machine, or nowhere (null), when the field stays whole. */
export type AskTexts = {
  keep(sessionId: string, text: AskText): Promise<TendUploadedFile | null>
  read(file: TendUploadedFile): Promise<string>
  pathOf(file: TendUploadedFile): Promise<string>
}

const ASK_TEXTS_NOT_KEPT = "This daemon keeps no ask texts in files."

export const ASK_TEXTS_INLINE: AskTexts = {
  keep: async () => null,
  read: async () => speakably(ASK_TEXTS_NOT_KEPT),
  pathOf: async () => speakably(ASK_TEXTS_NOT_KEPT),
}

export type SessionAsksOptions = {
  read(sessionId: string): SessionRecord
  patch(sessionId: string, change: (session: SessionRecord) => SessionRecord): Promise<void>
  now(): string
  mintId(): string
  redraw(sessionId: string, reveal: boolean): Promise<void>
  texts(): AskTexts
  handlers: AskAnswerHandlers
}

const refuse = (detail: string): never => speakably(detail)

const STATION_ASK_CLOSES = "A station's question closes through its station or the person."

const SIGN_IN_ASK_CLOSES = "A sign-in question closes when the sign-in finishes or the person dismisses it."

const PERSON: AskAnswerer = { kind: "person" }
const ASKER: AskAnswerer = { kind: "asker" }

const isRaisedBy = (raised: AskRaiser, by: AskRaiser): boolean => {
  if (raised.kind === "station" && by.kind === "station") return raised.stationId === by.stationId
  return raised.kind === "agent" && by.kind === "agent"
}

const sameValues = (left: readonly string[], right: readonly string[]): boolean =>
  left.length === right.length && left.every((value, index) => value === right[index])

const findAsk = (session: SessionRecord, askId: string): SessionAsk =>
  session.asks.find((candidate) => candidate.id === askId) ?? refuse("That question is no longer open.")

export const createSessionAsks = (options: SessionAsksOptions): SessionAsks => {
  const replaceAsk = (session: SessionRecord, next: SessionAsk): SessionRecord => ({
    ...session,
    asks: session.asks.map((candidate) => (candidate.id === next.id ? next : candidate)),
  })

  const fold = async (sessionId: string, ask: SessionAsk): Promise<SessionAsk> => {
    const texts = options.texts()
    const kept = await Promise.all(longAskTexts(ask).map(async (text) => [text.field, await texts.keep(sessionId, text)] as const))
    return askFolded(ask, Object.fromEntries(kept.flatMap(([field, file]) => (file === null ? [] : [[field, file] as const]))))
  }

  const unfold = async (ask: SessionAsk): Promise<SessionAsk> => {
    const texts = options.texts()
    const read = await Promise.all(Object.entries(ask.files ?? {}).map(async ([field, file]) => [field, await texts.read(file)] as const))
    return askUnfolded(ask, new Map(read))
  }

  const settle = async (sessionId: string, askId: string, values: readonly string[], by: AskAnswerer): Promise<void> => {
    const current = findAsk(options.read(sessionId), askId)
    const answered = current.answer !== null
      ? current
      : await fold(sessionId, { ...current, answer: { at: options.now(), by, values, delivery: { kind: "pending" } } })
    await options.patch(sessionId, (session) => {
      const ask = findAsk(session, askId)
      if (ask.answer !== null) {
        if (current.answer === null && !(sameValues(ask.answer.values, values) && sameValues(answered.answer!.values, values))) refuse("That question was already answered with other words.")
        return withoutAnswerDraftFor(session, askId)
      }
      return withoutAnswerDraftFor({ ...session, asks: keptAsks(session.asks.map((candidate) => (candidate.id === askId ? answered : candidate))) }, askId)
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
    const ask = await fold(sessionId, {
      id: `ask:${options.mintId()}`,
      askedAt: options.now(),
      raisedBy,
      context: input.context,
      questions: input.questions,
      wait: input.wait,
      ...(input.reliesOn.length === 0 ? {} : { reliesOn: input.reliesOn }),
      answer: null,
    })
    await options.patch(sessionId, (session) => ({ ...session, asks: keptAsks([...session.asks, ask]) }))
    await options.redraw(sessionId, true)
    return ask
  }

  const askAsAgent = async (sessionId: string, input: Record<string, unknown>): Promise<SessionAskAnswer> => {
    const asked = askInputOf(input, refuse)
    const ask = await raise(sessionId, { kind: "agent" }, asked)
    const message = asked.wait.waits
      ? `Asked (${ask.id}). Finish what does not depend on the answer, then end your turn. The answer arrives as a message.`
      : `Asked (${ask.id}). Go on assuming: ${asked.wait.assumption}. When the answer arrives, check the work that relied on it.`
    return { ask: ask.id, message }
  }

  const close = async (sessionId: string, askId: string, values: readonly string[]): Promise<void> => {
    await settle(sessionId, askId, values, PERSON)
    await record(sessionId, askId, { kind: "delivered", at: options.now() })
  }

  const closingWords = (ask: SessionAsk, why: string, answeredElsewhere: string | null): { readonly why: string; readonly elsewhere: string | null } => {
    if (ask.answer !== null) refuse("That question was already answered.")
    const reason = why.trim()
    if (reason === "") refuse("Say why the question is closed.")
    const elsewhere = answeredElsewhere?.trim() ?? ""
    if (elsewhere !== "" && askHoldsSecret(ask)) refuse(ASK_SENT_AT_ONCE)
    return { why: reason, elsewhere: elsewhere === "" ? null : elsewhere }
  }

  const withdraw = async (sessionId: string, askId: string, by: AskRaiser, why: string, answeredElsewhere: string | null): Promise<void> => {
    const ask = findAsk(options.read(sessionId), askId)
    if (ask.raisedBy.kind === "station" && by.kind !== "station") refuse(STATION_ASK_CLOSES)
    if (!isRaisedBy(ask.raisedBy, by)) refuse("Only the one who asked withdraws this question.")
    const words = closingWords(ask, why, answeredElsewhere)
    await settle(sessionId, askId, ask.questions.map(() => words.elsewhere ?? words.why), ASKER)
    await record(sessionId, askId, { kind: "delivered", at: options.now() })
  }

  const closeBy = async (sessionId: string, askId: string, closer: AskCloser, why: string, answeredElsewhere: string | null): Promise<void> => {
    const stored = findAsk(options.read(sessionId), askId)
    if (stored.raisedBy.kind === "station") refuse(STATION_ASK_CLOSES)
    if (stored.raisedBy.kind === "tend") refuse(SIGN_IN_ASK_CLOSES)
    const words = closingWords(stored, why, answeredElsewhere)
    const by: AskAnswerer = { kind: "closed", closedBy: closer, why: words.why, elsewhere: words.elsewhere !== null }
    const values = stored.questions.map(() => words.elsewhere ?? words.why)
    const ask = await unfold(stored)
    await settle(sessionId, askId, values, by)
    try {
      await options.handlers.agent.deliver({ sessionId, ask, values, by })
    } catch (error) {
      await record(sessionId, askId, { kind: "failed", detail: error instanceof Error ? error.message : String(error) })
      throw error
    }
    await record(sessionId, askId, { kind: "delivered", at: options.now() })
  }

  const answerSecret = async (sessionId: string, ask: SessionAsk, values: readonly string[]): Promise<void> => {
    if (ask.answer !== null) return
    const handler = options.handlers[ask.raisedBy.kind]
    handler.accepts(ask, values, null)
    await handler.deliver({ sessionId, ask, values, by: PERSON })
    await close(sessionId, ask.id, [ASK_SIGNED_IN_WORDS])
  }

  const answer = async (sessionId: string, askId: string, input: unknown, by: AskAnswerer): Promise<void> => {
    const stored = findAsk(options.read(sessionId), askId)
    if (by.kind === "session" && stored.raisedBy.kind !== "agent") refuse(ASK_PERSON_ONLY)
    const values = askAnswerValuesOf(stored, input, refuse)
    const ask = await unfold(stored)
    if (askHoldsSecret(ask)) return answerSecret(sessionId, ask, values)
    const handler = options.handlers[ask.raisedBy.kind]
    if (ask.answer !== null && !sameValues(ask.answer.values, values)) refuse("That question was already answered with other words.")
    if (ask.answer !== null && ask.answer.delivery.kind === "delivered") return
    const standing = ask.answer === null ? by : ask.answer.by
    const answeredBy = standing.kind === "session" ? standing.name : null
    handler.accepts(ask, values, answeredBy)
    await settle(sessionId, askId, values, standing)
    try {
      await handler.deliver({ sessionId, ask, values, by: standing })
    } catch (error) {
      await record(sessionId, askId, { kind: "failed", detail: error instanceof Error ? error.message : String(error) })
      throw error
    }
    await record(sessionId, askId, { kind: "delivered", at: options.now() })
  }

  const prepare: SessionAsks["prepare"] = async (sessionId, drafts, at) => {
    const session = options.read(sessionId)
    return Promise.all(drafts.map(async (draft) => {
      const { ask: stored, values } = draftableAnswer(session, draft.ask, draft.values)
      const ask = await unfold(stored)
      const answered = await fold(sessionId, { ...stored, answer: { at, by: PERSON, values, delivery: { kind: "delivered", at } } })
      return { ask: stored.id, body: askAnswerBody(ask, values, PERSON), answered }
    }))
  }

  return { raise, askAsAgent, answer, close, withdraw, closeBy, prepare, redraw: (sessionId) => options.redraw(sessionId, false) }
}
