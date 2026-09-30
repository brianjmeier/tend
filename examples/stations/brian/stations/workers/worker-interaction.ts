import type { ActionProps, InferActionInput, Tend } from "tend"

import { openAskFrom, type Ask } from "./lib/asks"
import { answerAudienceFor, type AnswerAudience } from "./lib/asks-actions"
import type { WorkerCard, WorkerRegion } from "./controller"
import type { replyToWorkerInput, workerTranscriptInput } from "./action-inputs"

type TranscriptInput = InferActionInput<typeof workerTranscriptInput>
type ReplyInput = InferActionInput<typeof replyToWorkerInput>

type Ports = {
  openAsks(): readonly Ask[]
  isRostered(sessionId: string): Promise<boolean>
  /** A double's replies already prompted, by Worker, claim and words: its exact retry says nothing twice. */
  sentDoubleReplies?: Set<string>
}

/** Workers presents one conversation to either audience. The Worker hears a
 * granted double's reply exactly as it hears the person's own prompt — the
 * double stays the caller only in the daemon's journal (Brian, 2026-09-30).
 * Both see the same standing ask and answer it through Workers' single
 * `answer` action. */
export type WorkerInteraction = {
  answers: AnswerAudience
  read(tend: Tend<WorkerRegion, WorkerCard>, input: TranscriptInput): Promise<unknown>
  reply(tend: Tend<WorkerRegion, WorkerCard>, input: ReplyInput): Promise<unknown>
}

type AudienceAdapter = {
  answers: AnswerAudience
  assertReach(workerId: string): Promise<void>
  reply(tend: Tend<WorkerRegion, WorkerCard>, input: ReplyInput): Promise<unknown>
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

const doubleClaim = (input: ReplyInput): string => {
  if (input.claimId === undefined || !/^double-claim-[0-9a-f]{64}$/.test(input.claimId)) throw new Error("A double reply needs one claim.")
  return input.claimId
}

const replyText = (text: string): string => {
	if (text.trim() === "" || text.length > 4_000) throw new Error("A reply needs at most 4,000 characters of answer.")
	return text
}

const personReplyText = (text: string, hasAttachments: boolean): string => {
	if (text.trim() === "" && !hasAttachments) throw new Error("A reply needs words or an attachment.")
	return text
}

const personAdapter = (ctx: ActionProps): AudienceAdapter => ({
  answers: answerAudienceFor(ctx),
  assertReach: async () => {},
	reply: async (tend, input) => {
		if (input.expectedInputRevision !== undefined) throw new Error("The person's ordinary reply does not take a double's fallback condition.")
		const attachments = input.attachments ?? []
		if (!ctx.sessions.find((session) => session.id === input.workerId)?.alive) await tend.sessions.revive(input.workerId)
		await tend.sessions.prompt({
			id: input.workerId,
			message: personReplyText(input.text, attachments.length > 0),
			...(attachments.length === 0 ? {} : { attachments: [...attachments] }),
			...(input.mode === undefined ? {} : { mode: input.mode }),
		})
		return {}
	},
})

const NO_SENT_REPLIES = new Set<string>()

/** A timed default goes only while the Worker has had no newer input than the one it named. */
const assertNoNewerInput = (ctx: ActionProps, input: ReplyInput): void => {
  if (input.expectedInputRevision === undefined) return
  const current = ctx.sessions.find((session) => session.id === input.workerId)?.inputRevision ?? 0
  if (current !== input.expectedInputRevision) throw new Error("The Worker has had newer input since that revision; the reply was not sent.")
}

const doubleAdapter = (ctx: ActionProps, ports: Ports): AudienceAdapter => ({
  answers: answerAudienceFor(ctx),
  assertReach: async (workerId) => {
    if (!(await ports.isRostered(workerId))) throw new Error("That Worker session is not on Workers' board.")
  },
	reply: async (tend, input) => {
		if ((input.attachments?.length ?? 0) > 0 || input.mode !== undefined) throw new Error("A double reply cannot include attachments or choose a delivery mode.")
		const claimId = doubleClaim(input)
		const text = replyText(input.text)
		const sent = ports.sentDoubleReplies ?? NO_SENT_REPLIES
		const key = JSON.stringify([input.workerId, claimId, text])
		if (sent.has(key)) return { claimId }
		assertNoNewerInput(ctx, input)
		if (!ctx.sessions.find((session) => session.id === input.workerId)?.alive) await tend.sessions.revive(input.workerId)
		await tend.sessions.prompt({ id: input.workerId, message: text })
		sent.add(key)
		return { claimId }
	},
})

export const workerInteractionFor = (ctx: ActionProps, ports: Ports): WorkerInteraction => {
  const audience = ctx.caller.kind === "user" ? personAdapter(ctx) : doubleAdapter(ctx, ports)
  const assertReach = async (workerId: string): Promise<void> => {
    workerOnBoard(ctx, workerId)
    await audience.assertReach(workerId)
  }
  return {
    answers: audience.answers,
    read: async (tend, input) => {
      await assertReach(input.workerId)
      const page = await transcript(tend, input)
      if (input.read === "content") return page
      const inputRevision = ctx.sessions.find((session) => session.id === input.workerId)?.inputRevision ?? 0
      return { ...page, ask: openAskFrom(ports.openAsks(), input.workerId), inputRevision }
    },
    reply: async (tend, input) => {
      await assertReach(input.workerId)
      return audience.reply(tend, input)
    },
  }
}
