import type { ActionProps, ConversationPromptAnswer, InferActionInput, SessionSendAnswer, Tend } from "tend"

import { openAskFrom, type Ask } from "./lib/asks"
import { answerAudienceFor, type AnswerAudience } from "./lib/asks-actions"
import type { WorkerCard, WorkerRegion } from "./controller"
import type { messageWorkerInput, replyToWorkerInput, workerTranscriptInput } from "./action-inputs"

type TranscriptInput = InferActionInput<typeof workerTranscriptInput>
type ReplyInput = InferActionInput<typeof replyToWorkerInput>
type MessageInput = InferActionInput<typeof messageWorkerInput>

type Ports = {
  openAsks(): readonly Ask[]
}

export type WorkerInteraction = {
  answers: AnswerAudience
  read(tend: Tend<WorkerRegion, WorkerCard>, input: TranscriptInput): Promise<unknown>
  reply(tend: Tend<WorkerRegion, WorkerCard>, input: ReplyInput): Promise<ConversationPromptAnswer>
  message(tend: Tend<WorkerRegion, WorkerCard>, input: MessageInput): Promise<SessionSendAnswer>
}

const workerOnBoard = (ctx: ActionProps, workerId: string): void => {
  if (!ctx.sessions.some((session) => session.id === workerId)) throw new Error("That Worker session is not on Workers' board.")
}

const transcript = (tend: Tend<WorkerRegion, WorkerCard>, input: TranscriptInput) => {
  if (input.read === undefined || input.read === "recent") return tend.sessions.transcript({ id: input.workerId })
  if (input.read === "content") {
    if (input.contentId === undefined) throw new Error("An exact transcript read needs its content id.")
    return tend.sessions.transcript({ id: input.workerId, read: "content", contentId: input.contentId, ...(input.offset === undefined ? {} : { offset: input.offset }) })
  }
  if (input.cursor === undefined) throw new Error("A transcript page read needs its cursor.")
  return tend.sessions.transcript({ id: input.workerId, read: input.read, cursor: input.cursor })
}

const requiredWords = (text: string, hasAttachments: boolean): string => {
  if (text.trim() === "" && !hasAttachments) throw new Error("A reply needs words or an attachment.")
  return text
}

export const workerInteractionFor = (ctx: ActionProps, ports: Ports): WorkerInteraction => ({
  answers: answerAudienceFor(ctx),
  read: async (tend, input) => {
    if (ctx.caller.kind !== "user") throw new Error("Only the person reads a Worker's transcript here.")
    workerOnBoard(ctx, input.workerId)
    const page = await transcript(tend, input)
    if (input.read === "content") return page
    const inputRevision = ctx.sessions.find((session) => session.id === input.workerId)?.inputRevision ?? 0
    return { ...page, ask: openAskFrom(ports.openAsks(), input.workerId), inputRevision }
  },
  reply: async (tend, input) => {
    if (ctx.caller.kind !== "user") throw new Error("Only the person replies to a Worker here.")
    workerOnBoard(ctx, input.workerId)
    const attachments = input.attachments ?? []
    if (!ctx.sessions.find((session) => session.id === input.workerId)?.alive) await tend.sessions.revive(input.workerId, { then: "words" })
    return await tend.sessions.prompt({
      id: input.workerId,
      message: requiredWords(input.text, attachments.length > 0),
      recall: input.text,
      ...(input.requestId === undefined ? {} : { requestId: input.requestId }),
      ...(attachments.length === 0 ? {} : { attachments: [...attachments] }),
      delivery: input.delivery ?? "queue",
    })
  },
  message: async (tend, input) => {
    workerOnBoard(ctx, input.workerId)
    return await tend.sessions.send({ id: input.workerId, body: requiredWords(input.text, false), delivery: "queue" })
  },
})
