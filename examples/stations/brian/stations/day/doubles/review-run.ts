// review-run.ts — Day's grantReview for its doubles (Brian, 2026-09-30: the gate). A read of the transcript or brief, and the double's own account in Day's book, pass without a model: they reach nobody. Every other call — an answer or reply that reaches the worker, a ticket filed or withdrawn, a door Day does not know — is judged first: an `if` refuses worker-bound words that name Brian; otherwise a fresh checker session per call, holding only an unreviewed read grant on that one worker, is handed the exact call, the claim, the Goal and block, Brian's standing rulings and the double's own recent transcript, and answers the fixed verdict. It fails closed — an error, an unreadable verdict, or no verdict inside the budget refuses —, and every judged call's review is saved before the verdict returns, so Catch up and Log join it onto the journal.

import { createHash } from "node:crypto"

import type { ConversationTranscriptAnswer, GrantReviewRequest, GrantReviewVerdict, SessionSummary, Tend } from "tend"

import type { DayDraw } from "../context"
import { messageOf } from "../lib/errors"
import type { DoubleClaimBook, DoubleReview, DoubleSignal } from "./claims"
import { checkerInstructionsOf, decodeReviewVerdict, NAMES_BRIAN, namesBrian, quotedTranscriptOf, reviewMaterialOf, saidOf, type ReviewVerdict } from "./gate"
import { claimOfCall, digestOf, doorKindOf, type DoubleDoors } from "./verification"

export const REVIEW_REF_KIND = "double-review"

/** What the checker is told of the worker, read from Day's own state at review time. */
export type ReviewContext = { readonly workerTitle: string; readonly question: string; readonly brief: unknown }

export type ReviewPorts = {
  readonly tend: Tend<DayDraw>
  readonly doors: DoubleDoors
  readonly budgetMs: number
  now(): number
  readBook(): Promise<DoubleClaimBook>
  saveReview(review: DoubleReview): Promise<void>
  contextOf(claim: DoubleSignal): Promise<ReviewContext>
}

type Checked = { verdict: ReviewVerdict; checkerId?: string }

const lastAgentText = (transcript: ConversationTranscriptAnswer): string =>
  transcript.items.flatMap((row) => row.item.role === "agent"
    ? [row.item.parts.flatMap((part) => part.kind === "text" ? [part.text] : []).join("\n")]
    : []).at(-1) ?? ""

const jsonOf = (text: string): unknown => JSON.parse(text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, ""))

const epochOf = (checkerId: string): string => `double-review-${createHash("sha256").update(checkerId).digest("hex").slice(0, 48)}`

/** One checker, one call: spawned with its instructions and the material, granted the worker's transcript read alone — never a reviewed grant —, and read back once it rests. `late` stops the wait once the budget is spent. */
const runChecker = async (ports: ReviewPorts, request: GrantReviewRequest, claim: DoubleSignal, spawned: { id?: string }, late: () => boolean): Promise<Checked> => {
  const { tend, doors } = ports
  const context = await ports.contextOf(claim)
  const transcript = await tend.sessions.transcript({ id: request.call.sessionId }) as ConversationTranscriptAnswer
  const prompt = [checkerInstructionsOf(doors.workersId, claim.sessionId), reviewMaterialOf({
    operation: request.call.operation, input: request.call.input, workerId: claim.sessionId, workerTitle: context.workerTitle,
    question: context.question, claimMail: claim.mailBody, brief: context.brief, doubleTranscript: quotedTranscriptOf(transcript),
  })].join("\n\n")
  const session = await tend.sessions.spawn({ displayName: `Check · ${context.workerTitle}`, refs: [{ kind: REVIEW_REF_KIND, id: claim.id }], conversation: { prompt } })
  spawned.id = session.id
  const epoch = epochOf(session.id)
  await tend.grants.mint({ sessionId: session.id, for: "user", resources: [claim.sessionId], operations: [`actions.${doors.workersId}.readWorkerTranscript`], epoch })
  try {
    let answer = await tend.sessions.await({ session: { id: session.id, until: "resting" }, timeoutMs: 30_000 })
    while (!(answer.kind === "session" && answer.state === "resting") && !late()) {
      if (answer.kind === "session" && answer.state === "gone") throw new Error("The checker session ended without a verdict.")
      answer = await tend.sessions.await({ session: { id: session.id, until: "resting" }, timeoutMs: 30_000 })
    }
    const verdict = decodeReviewVerdict(jsonOf(lastAgentText(await tend.sessions.transcript({ id: session.id }) as ConversationTranscriptAnswer)))
    return { verdict, checkerId: session.id }
  } finally {
    await tend.grants.revoke({ sessionId: session.id, epoch }).catch(() => undefined)
  }
}

/** The checker inside the budget; whatever does not answer in it refuses. */
const withinBudget = async (ports: ReviewPorts, request: GrantReviewRequest, claim: DoubleSignal): Promise<Checked> => {
  const spawned: { id?: string } = {}
  let isLate = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<Checked>((resolve) => {
    timer = setTimeout(() => {
      isLate = true
      resolve({ verdict: { verdict: "refuse", reason: "The review did not finish in time, so the call was not made." }, ...(spawned.id === undefined ? {} : { checkerId: spawned.id }) })
    }, ports.budgetMs)
  })
  const checked = runChecker(ports, request, claim, spawned, () => isLate).catch((error: unknown): Checked => ({
    verdict: { verdict: "refuse", reason: `The review could not finish, so the call was not made: ${messageOf(error).slice(0, 300)}` },
    ...(spawned.id === undefined ? {} : { checkerId: spawned.id }),
  }))
  try {
    return await Promise.race([checked, late])
  } finally {
    clearTimeout(timer)
  }
}

const verdictOf = (verdict: ReviewVerdict): GrantReviewVerdict => (verdict.verdict === "allow" ? { allow: true } : { allow: false, reason: verdict.reason })

export const reviewDoubleCall = async (ports: ReviewPorts, request: GrantReviewRequest, sessions: readonly SessionSummary[]): Promise<GrantReviewVerdict> => {
  const kind = doorKindOf(ports.doors, request.call.operation)
  if (kind === "read" || kind === "record") return { allow: true }
  const at = ports.now()
  const book = await ports.readBook()
  const claim = claimOfCall(book, { epoch: request.grant.epoch, resource: request.call.resource, sessionId: request.call.sessionId, at: new Date(at).toISOString() })
  const isItsDouble = claim?.doubleId === request.call.sessionId && sessions.some((session) => session.id === request.call.sessionId)
  if (claim === undefined || !isItsDouble) return { allow: false, reason: "Day holds no claim of this session's that this call answers." }
  const said = saidOf(request.call.operation, request.call.input)
  const checked: Checked = namesBrian(said) ? { verdict: { verdict: "refuse", reason: NAMES_BRIAN } } : await withinBudget(ports, request, claim)
  const context = await ports.contextOf(claim).catch((): ReviewContext => ({ workerTitle: claim.workerTitle, question: "", brief: null }))
  await ports.saveReview({
    claimId: claim.id, doubleId: request.call.sessionId, operation: request.call.operation, resource: request.call.resource, grantEpoch: request.grant.epoch,
    inputHash: digestOf(request.call.input), said, question: context.question.slice(0, 2_000), verdict: checked.verdict.verdict, reason: checked.verdict.reason.slice(0, 2_000),
    ...(checked.checkerId === undefined ? {} : { checkerId: checked.checkerId }), at: new Date(at).toISOString(),
  })
  return verdictOf(checked.verdict)
}
