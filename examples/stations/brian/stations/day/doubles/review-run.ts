// review-run.ts — Day's grantReview (Brian, 2026-09-30: the gate; 2026-10-01: one long-standing checker per reviewed session, and the assistant's mail to workers through the same gate). A read of a transcript or brief, and a double's own account in Day's book, pass without a model: they reach nobody. Every other call is judged first: an `if` refuses worker-bound words that name Brian; otherwise the caller's one checker — a Day session spawned on its first judged call and kept, holding only unreviewed read grants on the workers it judged calls to — is handed the exact call, what Day knows of the worker, and only what is new in the caller's transcript since its last review; it answers the fixed verdict naming this review. A checker that is gone is spawned again and primed. Reviews of one caller take turns. It fails closed — an error, an unreadable verdict, or no verdict inside the budget refuses —, and every judged call of a double's is saved before the verdict returns, so Catch up and Log join it onto the journal. Trade-off (Brian's choice): the checker carries station across calls instead of re-reading everything, so earlier material can colour a later verdict; each verdict must name its review, so a stale answer is never read as this one's.

import { createHash } from "node:crypto"

import type { ConversationTranscriptAnswer, GrantReviewRequest, GrantReviewVerdict, SessionSummary, Tend } from "tend"

import { isAssistantSession } from "../assistant"
import type { DayDraw } from "../station"
import { messageOf } from "../lib/errors"
import type { DoubleClaimBook, DoubleReview, DoubleSignal, Reviewer } from "./claims"
import { assistantCheckerInstructionsOf, checkerInstructionsOf, decodeReviewVerdict, NAMES_BRIAN, namesBrian, reviewMessageOf, saidOf, seenThroughOf, transcriptNewsOf, type ReviewMaterial, type ReviewVerdict } from "./gate"
import { claimOfCall, digestOf, doorKindOf, type DoubleDoors } from "./verification"

export const REVIEW_REF_KIND = "double-review"

/** What the checker is told of the worker, read from Day's own state at review time. */
export type ReviewStation = { readonly workerTitle: string; readonly question: string; readonly brief: unknown }

/** One caller's reviews take turns, so its checker judges one call at a time. */
export type ReviewQueue = <T>(owner: string, run: () => Promise<T>) => Promise<T>

export const createReviewQueue = (): ReviewQueue => {
  const turns = new Map<string, Promise<unknown>>()
  return <T>(owner: string, run: () => Promise<T>): Promise<T> => {
    const previous = turns.get(owner) ?? Promise.resolve()
    const next = previous.then(run, run)
    const settled = next.then(() => undefined, () => undefined)
    turns.set(owner, settled)
    void settled.then(() => { if (turns.get(owner) === settled) turns.delete(owner) })
    return next
  }
}

export type ReviewPorts = {
  readonly tend: Tend<DayDraw>
  readonly doors: DoubleDoors
  readonly budgetMs: number
  readonly queue: ReviewQueue
  now(): number
  readBook(): Promise<DoubleClaimBook>
  saveReview(review: DoubleReview): Promise<void>
  saveReviewer(reviewer: Reviewer): Promise<void>
  stationOf(claim: DoubleSignal): Promise<ReviewStation>
  workerStationOf(workerId: string): Promise<ReviewStation>
  /** DAY-06: friction a checker noted beside its verdict, kept as Day's own record. */
  noteFriction(note: { flow: string; step: string; what: string; why: string; by: string }): Promise<void>
}

type Checked = { verdict: ReviewVerdict; checkerId?: string }

const TIMED_OUT: ReviewVerdict = { verdict: "refuse", reason: "The review did not finish in time, so the call was not made." }

/** One call to judge: whose checker, the worker it reaches, the checker's standing instructions, and the material. */
type Job = { owner: string; workerId: string; displayName: string; instructions: string; material: ReviewMaterial }

/** The checker's read grant on one worker: an epoch of its own, so retirement can revoke it by name. */
export const reviewerEpochOf = (checkerId: string, workerId: string): string =>
  `double-review-${createHash("sha256").update(`${checkerId}\n${workerId}`).digest("hex").slice(0, 48)}`

const reviewIdOf = (job: Job, at: number): string =>
  createHash("sha256").update(JSON.stringify([job.owner, job.material.operation, job.workerId, digestOf(job.material.input ?? null), at])).digest("hex").slice(0, 16)

const agentTextsOf = (transcript: ConversationTranscriptAnswer): string[] =>
  transcript.items.flatMap((row) => row.item.role === "agent"
    ? [row.item.parts.flatMap((part) => part.kind === "text" ? [part.text] : []).join("\n")]
    : [])

const jsonOf = (text: string): unknown => JSON.parse(text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, ""))

/** The checker's answer to this review, if it gave one: its last words naming the review must be the fixed verdict, or the review fails. */
const verdictIn = (transcript: ConversationTranscriptAnswer, reviewId: string): ReviewVerdict | null => {
  const answer = agentTextsOf(transcript).filter((text) => text.includes(reviewId)).at(-1)
  if (answer === undefined) return null
  return decodeReviewVerdict(jsonOf(answer), reviewId)
}

const readOperationOf = (doors: DoubleDoors): string => `actions.${doors.workersId}.readWorkerTranscript`

/** The caller's checker: the one standing, else a new one spawned empty, granted, then primed — no words reach it before its grant. The review is then sent, and its verdict awaited until `late`. */
const runChecker = async (ports: ReviewPorts, job: Job, sessions: readonly SessionSummary[], spawned: { id?: string }, late: () => boolean): Promise<Checked> => {
  const { tend } = ports
  const standing = ((await ports.readBook()).reviewers ?? []).find((reviewer) => reviewer.owner === job.owner)
  const kept = standing !== undefined && sessions.some((session) => session.id === standing.checkerId) ? standing : undefined
  const transcript = await tend.sessions.transcript({ id: job.owner }) as ConversationTranscriptAnswer
  const seen = kept?.seen ?? ""
  const news = transcriptNewsOf(transcript.items, seen)
  const at = ports.now()
  const reviewId = reviewIdOf(job, at)
  const message = reviewMessageOf(reviewId, job.material, news)
  const checkerId = kept?.checkerId ?? (await tend.sessions.spawn({ displayName: job.displayName, refs: [{ kind: REVIEW_REF_KIND, id: job.owner }], conversation: {} })).id
  spawned.id = checkerId
  const workers = kept?.workers ?? []
  if (job.workerId !== "" && !workers.includes(job.workerId)) {
    await tend.grants.mint({ sessionId: checkerId, for: "user", resources: [job.workerId], operations: [readOperationOf(ports.doors)], epoch: reviewerEpochOf(checkerId, job.workerId) })
  }
  await ports.saveReviewer({ owner: job.owner, checkerId, workers: [...new Set([...workers, job.workerId])].filter((each) => each !== ""), seen: seenThroughOf(news.rows, seen), at: kept?.at ?? new Date(at).toISOString() })
  await tend.sessions.send({ id: checkerId, body: kept === undefined ? [job.instructions, message].join("\n\n") : message, requestId: `review-${reviewId}`, delivery: "queue" })
  while (!late()) {
    const answer = await tend.sessions.await({ session: { id: checkerId, until: "resting" }, timeoutMs: 30_000 })
    if (answer.kind === "session" && answer.state === "gone") throw new Error("The checker session ended without a verdict.")
    const verdict = answer.kind === "session" && answer.state === "resting" ? verdictIn(await tend.sessions.transcript({ id: checkerId }) as ConversationTranscriptAnswer, reviewId) : null
    if (verdict !== null) return { verdict, checkerId }
    await tend.sessions.await({ session: { id: checkerId, until: "alive" }, timeoutMs: 5_000 })
  }
  return { verdict: TIMED_OUT, checkerId }
}

/** The checker inside the budget, queued behind its caller's earlier reviews; whatever does not answer in it refuses. */
const withinBudget = async (ports: ReviewPorts, job: Job, sessions: readonly SessionSummary[]): Promise<Checked> => {
  const spawned: { id?: string } = {}
  let isLate = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<Checked>((resolve) => {
    timer = setTimeout(() => {
      isLate = true
      resolve({ verdict: TIMED_OUT, ...(spawned.id === undefined ? {} : { checkerId: spawned.id }) })
    }, ports.budgetMs)
  })
  const checked = ports.queue(job.owner, () => (isLate ? Promise.reject(new Error("Its turn came after the budget.")) : runChecker(ports, job, sessions, spawned, () => isLate))).catch((error: unknown): Checked => ({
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

/** DAY-06: a checker's note of friction reaches Day through its reviewer, Day's own code, never through a tool of the checker's; a note that fails to keep never touches the verdict. */
const notingFriction = async (ports: ReviewPorts, checked: Checked, flow: string, operation: string): Promise<void> => {
  if (checked.verdict.friction === undefined || checked.checkerId === undefined) return
  await ports.noteFriction({ flow, step: operation.split(".").at(-1) ?? operation, what: checked.verdict.friction, why: `The checker noted it while reviewing the call; its verdict was ${checked.verdict.verdict}: ${checked.verdict.reason}`, by: checked.checkerId }).catch(() => undefined)
}

const judged = (ports: ReviewPorts, job: Job, sessions: readonly SessionSummary[]): Promise<Checked> =>
  namesBrian(saidOf(job.material.operation, job.material.input)) ? Promise.resolve({ verdict: { verdict: "refuse", reason: NAMES_BRIAN } }) : withinBudget(ports, job, sessions)

export const reviewDoubleCall = async (ports: ReviewPorts, request: GrantReviewRequest, sessions: readonly SessionSummary[]): Promise<GrantReviewVerdict> => {
  const kind = doorKindOf(ports.doors, request.call.operation)
  if (kind === "read" || kind === "record") return { allow: true }
  const at = ports.now()
  const book = await ports.readBook()
  const claim = claimOfCall(book, { epoch: request.grant.epoch, resource: request.call.resource, sessionId: request.call.sessionId, at: new Date(at).toISOString() })
  const isItsDouble = claim?.doubleId === request.call.sessionId && sessions.some((session) => session.id === request.call.sessionId)
  if (claim === undefined || !isItsDouble) return { allow: false, reason: "Day holds no claim of this session's that this call answers." }
  const said = saidOf(request.call.operation, request.call.input)
  const station = await ports.stationOf(claim).catch((): ReviewStation => ({ workerTitle: claim.workerTitle, question: "", brief: null }))
  const checked = await judged(ports, {
    owner: request.call.sessionId, workerId: claim.sessionId, displayName: `Check · ${station.workerTitle}`,
    instructions: checkerInstructionsOf(ports.doors.workersId, claim.sessionId),
    material: { operation: request.call.operation, input: request.call.input, workerId: claim.sessionId, workerTitle: station.workerTitle, question: station.question, claimMail: claim.mailBody, brief: station.brief },
  }, sessions)
  await ports.saveReview({
    claimId: claim.id, doubleId: request.call.sessionId, operation: request.call.operation, resource: request.call.resource, grantEpoch: request.grant.epoch,
    inputHash: digestOf(request.call.input), said, question: station.question.slice(0, 2_000), verdict: checked.verdict.verdict, reason: checked.verdict.reason.slice(0, 2_000),
    ...(checked.checkerId === undefined ? {} : { checkerId: checked.checkerId }), at: new Date(at).toISOString(),
  })
  await notingFriction(ports, checked, "A double's answer", request.call.operation)
  return verdictOf(checked.verdict)
}

/** Answer 2 (2026-10-01): the assistant's mail to a worker passes the same gate, judged against its own role by its own standing checker. Its reads pass. */
export const reviewAssistantCall = async (ports: ReviewPorts, request: GrantReviewRequest, sessions: readonly SessionSummary[]): Promise<GrantReviewVerdict> => {
  if (request.call.operation === readOperationOf(ports.doors)) return { allow: true }
  const workerId = request.call.resource
  const station = await ports.workerStationOf(workerId).catch((): ReviewStation => ({ workerTitle: workerId, question: "", brief: null }))
  const checked = await judged(ports, {
    owner: request.call.sessionId, workerId, displayName: "Check · Day assistant",
    instructions: assistantCheckerInstructionsOf(ports.doors.workersId),
    material: { operation: request.call.operation, input: request.call.input, workerId, workerTitle: station.workerTitle, question: station.question, brief: station.brief },
  }, sessions)
  await notingFriction(ports, checked, "The assistant's message to a worker", request.call.operation)
  return verdictOf(checked.verdict)
}

/** DAY-05 answer 3: a ticked act of the assistant's that reaches outside Tend or deletes is judged by its standing checker, by the ticked-act rule; it reaches no worker, so the checker is granted no read for it. */
export const reviewAssistantAct = async (ports: ReviewPorts, request: GrantReviewRequest, sessions: readonly SessionSummary[]): Promise<GrantReviewVerdict> => {
  const checked = await judged(ports, {
    owner: request.call.sessionId, workerId: "", displayName: "Check · Day assistant",
    instructions: assistantCheckerInstructionsOf(ports.doors.workersId),
    material: { operation: request.call.operation, input: request.call.input, workerId: "", workerTitle: "", question: "", brief: null, act: true },
  }, sessions)
  return verdictOf(checked.verdict)
}

/** Day's one grantReview: its assistant's calls, else a double's. */
export const reviewCall = (ports: ReviewPorts, request: GrantReviewRequest, sessions: readonly SessionSummary[]): Promise<GrantReviewVerdict> => {
  const caller = sessions.find((session) => session.id === request.call.sessionId)
  return caller !== undefined && isAssistantSession(caller) ? reviewAssistantCall(ports, request, sessions) : reviewDoubleCall(ports, request, sessions)
}
