// runtime.ts — Day's doubles at the Tend boundary: each tick claims what waits on Brian while he is away, closes and retires what is over, dispatches the open window's claims to their doubles, nudges a double that rests with a claim open, and times each held question's default; Catch up and the Log are read from Day's book joined onto the daemon's grant journal; the gate judges every call a double or the assistant makes under a reviewed grant. The pure transitions live beside it in doubles/; the wiring and the verbs are station.ts's.

import type { ActionProps, StationRequest, ConversationTranscriptAnswer, GrantReviewRequest, GrantReviewVerdict, ManagedWork, SessionSummary, Tend } from "tend"

import type { DayDraw } from "../station"
import { everyWorkerOf, type DayWorkerFeed } from "../lib/day-worker-feed"
import { quietly } from "../lib/errors"
import type { Items } from "../lib/published-items"
import type { State } from "../memory"
import { isNightOn, runningNewBlockersOf, type Eligibility } from "../night"
import { EMPTY_CATCH_UP, type DrawnCatchUp, type DrawnCatchUpWindow } from "../presentation"
import type { Instant, PlanningClock, PlanningDay } from "../time"
import { doubleBriefOf } from "./brief"
import { answeredClaimsOf, catchUpOf, isClaimStillWaiting, workerTitlesOf } from "./catch-up"
import { grantEpochsOfWindow, setAsideProposalsOf, type DoubleClaimBook, type DoubleTicket, type DoubleUndoGrant } from "./claims"
import { closeDoubleEpochs } from "./close"
import { dispatchDoubleClaims, DOUBLE_REF_KIND, isDoubleOf } from "./dispatch"
import { escalationStep, escalationWaitOf } from "./escalation"
import { createGrantCallArchive } from "./grant-calls"
import { assistantLogEntries, doubleLogEntries, type DoubleLogEntry } from "./log"
import { claimMailWasSent } from "./mailbox"
import { markNudged, markSilent, nudgeStepsOf, restOf, type DoubleRest } from "./nudge"
import { markDoubleRetired, retiringDoublesOf } from "./retire"
import { createReviewQueue, reviewAssistantAct, reviewCall, reviewerEpochOf, type ReviewStation, type ReviewPorts } from "./review-run"
import { assignDoubleAndSave, changeDoubleBook, claimAndSave, closeDoubleEpoch, readDoubleClaimBook, recordDoubleEscalation, saveDoubleReview, saveReviewer, suppressClosedDoubleEscalations } from "./store"
import { askTicketWithdraw, recordTicketAsked, ticketClaimFor, ticketFilingOf, ticketSuggestionsOf, ticketWithdrawOpeningsOf } from "./tickets"
import { markUndoRevoked, undoGrantsToRevoke } from "./undo-grant"

export type DoublesPorts = {
  readonly dayId: string
  readonly workersId: string
  readonly backlogId: string
  readonly root: string
  readonly clock: PlanningClock
  /** Doubles stand only where Day's sweep can run them. */
  readonly isOn: boolean
  readonly reviewBudgetMs: number
  now(): Instant
  sleep(ms: number): ManagedWork<void>
  loadState(): Promise<State>
  inTurn<T>(run: () => Promise<T>): Promise<T>
  currentWorkers(): Promise<DayWorkerFeed>
  eligibility(): Promise<Eligibility>
  readItems(): Promise<Items>
  logging(words: string): Promise<void>
  drawn(tend: Tend<DayDraw>): Promise<void>
  /** DAY-06: friction a checker noted beside its verdict. */
  noteFriction(note: { flow: string; step: string; what: string; why: string; by: string }): Promise<void>
}

export type DoubleRecord = { catchUp: DrawnCatchUp; log: DoubleLogEntry[]; logDays: { day: PlanningDay; count: number }[]; hasHandover: boolean }

export const createDoubles = (ports: DoublesPorts) => {
  const { dayId, workersId, backlogId, root, clock, now, inTurn } = ports
  const doors = { dayId, workersId }
  // The v2 pages retain their predecessor cursor so unfinished outcomes can be refreshed.
  const grantCalls = createGrantCallArchive(`${root}/grant-calls-v2`, clock)
  const openWindow = async () => (await ports.loadState()).afk.find((window) => window.to === undefined)
  /** Night is configuration (2026-09-30): while a Night window is open, its held questions raise no card and a default goes at once. */
  const isNightEpoch = (state: State, epoch: string): boolean => isNightOn(state.night) && state.night.window?.afkEpoch === epoch
  const escalationWaitFor = async (claimId: string, book: DoubleClaimBook): Promise<number> => {
    const claim = book.claims.find((entry) => entry.id === claimId)
    return escalationWaitOf(claim !== undefined && isNightEpoch(await ports.loadState(), claim.epoch))
  }
  const isEpochOpen = async (epoch: string): Promise<boolean> => (await openWindow())?.epoch === epoch
  /** Mail committed only while its window is still open; false when Back won that order. */
  const sendWhileOpen = (tend: Tend<DayDraw>, epoch: string, input: { id: string; body: string; requestId: string; tags?: string[] }): Promise<boolean> => inTurn(async () => {
    if (!(await isEpochOpen(epoch))) return false
    await tend.sessions.send({ ...input, delivery: "queue" })
    return true
  })
  const runningEscalations = new Set<string>()
  const runEscalation = async (tend: Tend<DayDraw>, claimId: string): Promise<void> => {
    await inTurn(async () => {
      const book = await readDoubleClaimBook(root)
      const step = escalationStep(book, claimId, await ports.currentWorkers(), (await openWindow())?.epoch, now(), workersId, await escalationWaitFor(claimId, book))
      if (step.kind === "suppress") await recordDoubleEscalation(root, claimId, "suppressed", new Date(now()).toISOString())
      if (step.kind !== "send") return
      await tend.sessions.send({ id: step.decision.doubleId, body: step.body, requestId: step.requestId, delivery: "queue" })
      await recordDoubleEscalation(root, claimId, "sent", new Date(now()).toISOString())
    })
    await ports.drawn(tend)
  }
  const scheduleEscalations = async (tend: Tend<DayDraw>): Promise<void> => {
    const book = await readDoubleClaimBook(root)
    for (const escalation of book.escalations) {
      if (escalation.state !== "pending" || runningEscalations.has(escalation.claimId)) continue
      const decision = book.decisions.find((entry) => entry.claimId === escalation.claimId)
      if (decision === undefined) continue
      runningEscalations.add(escalation.claimId)
      const wait = Math.max(0, Date.parse(decision.recordedAt) + await escalationWaitFor(escalation.claimId, book) - now())
      void tend.manage(() => ports.sleep(wait)).then(
        () => runEscalation(tend, escalation.claimId),
        () => undefined,
      ).finally(() => runningEscalations.delete(escalation.claimId)).catch(() => {})
    }
  }
  /** Every call a window's claims were served under: its own grant's and each ticket claim's. */
  const windowCalls = (book: DoubleClaimBook, epoch: string) => grantEpochsOfWindow(book, epoch).flatMap((each) => grantCalls.forEpoch(each))
  const syncCalls = (tend: Tend<DayDraw>) => grantCalls.sync((input) => tend.grants.calls(input))
  /** Every claim whose answer the daemon journal shows reached the worker, across every window; none when the journal will not read. */
  const answeredClaims = async (tend: Tend<DayDraw>, book: DoubleClaimBook): Promise<Set<string>> => {
    if (book.claims.length === 0) return new Set()
    const read = async (): Promise<Set<string>> => {
      await syncCalls(tend)
      const epochs = [...new Set(book.claims.map((claim) => claim.epoch))]
      return answeredClaimsOf(book, epochs.flatMap((epoch) => windowCalls(book, epoch)), doors)
    }
    return (await quietly(read())) ?? new Set()
  }
  const closeDoubles = async (tend: Tend<DayDraw>, sessions: readonly SessionSummary[], book: DoubleClaimBook): Promise<void> =>
    closeDoubleEpochs({
      sessions,
      isOpen: isEpochOpen,
      closedAt: async (epoch) => (await ports.loadState()).afk.find((window) => window.epoch === epoch)?.to,
      now,
      wasSent: (doubleId, claim) => claimMailWasSent(tend.sessions, dayId, doubleId, claim),
      revoke: (doubleId, epoch) => inTurn(() => tend.grants.revoke({ sessionId: doubleId, epoch })),
      markClosed: (workerId, epoch) => closeDoubleEpoch(root, workerId, epoch).then(() => undefined),
    }, book, await answeredClaims(tend, book))
  /** What each standing double handed a claim in this window stands at; one whose transcript will not read is left for the next pass. */
  const restsOf = async (tend: Tend<DayDraw>, sessions: readonly SessionSummary[], book: DoubleClaimBook, epoch: string): Promise<Map<string, DoubleRest>> => {
    const ids = new Set(book.claims.flatMap((claim) => (claim.epoch === epoch && claim.doubleId !== undefined ? [claim.doubleId] : [])))
    const read = await Promise.all(sessions.filter((session) => ids.has(session.id)).map(async (session) => {
      const transcript = await quietly(tend.sessions.transcript({ id: session.id }) as Promise<ConversationTranscriptAnswer>)
      return transcript === undefined ? [] : [[session.id, restOf(transcript, session.alive)] as const]
    }))
    return new Map(read.flat())
  }
  /** A double ends every turn with a call unless it is answering the person (Brian, 2026-10-01): one resting on Day's mail with a claim open is nudged once, the nudge saved once committed; resting so again after it, the claim waits on Brian. */
  const nudgeDoubles = async (tend: Tend<DayDraw>, sessions: readonly SessionSummary[], workers: DayWorkerFeed, epoch: string): Promise<void> => {
    const book = await readDoubleClaimBook(root)
    const steps = nudgeStepsOf(book, epoch, await answeredClaims(tend, book), isClaimStillWaiting(workers), await restsOf(tend, sessions, book, epoch))
    for (const step of steps) {
      const at = new Date(now()).toISOString()
      if (step.kind === "silent") await changeDoubleBook(root, (current) => markSilent(current, step.claimId, at))
      if (step.kind === "nudge" && await sendWhileOpen(tend, epoch, { id: step.doubleId, body: step.body, requestId: step.requestId })) await changeDoubleBook(root, (current) => markNudged(current, step.claimId, at))
    }
  }
  const revokeUndoGrant = async (tend: Tend<DayDraw>, grant: DoubleUndoGrant): Promise<void> => {
    await tend.grants.revoke({ sessionId: grant.doubleId, epoch: grant.epoch })
    await changeDoubleBook(root, (book) => markUndoRevoked(book, grant.doubleId, grant.epoch))
  }
  /** Needs-you rulings: a re-grant after Back ends once its double recorded the undo, or its time ran out; revoked at the daemon first, then marked. */
  const revokeUndoGrants = async (tend: Tend<DayDraw>): Promise<void> => {
    for (const grant of undoGrantsToRevoke(await readDoubleClaimBook(root), now())) await revokeUndoGrant(tend, grant)
  }
  /** A double's standing checker goes with it: its read grants revoked by their epochs, its session archived. */
  const retireReviewerOf = async (tend: Tend<DayDraw>, sessions: readonly SessionSummary[], book: DoubleClaimBook, owner: string): Promise<void> => {
    const reviewer = (book.reviewers ?? []).find((each) => each.owner === owner)
    if (reviewer === undefined) return
    for (const workerId of reviewer.workers) await tend.grants.revoke({ sessionId: reviewer.checkerId, epoch: reviewerEpochOf(reviewer.checkerId, workerId) })
    if (sessions.some((session) => session.id === reviewer.checkerId)) await tend.sessions.archive(reviewer.checkerId)
  }
  const workerTitleIn = (book: DoubleClaimBook, workerId: string): string => book.claims.find((claim) => claim.sessionId === workerId)?.workerTitle ?? workerId
  /** Needs-you rulings: a double retires once its Worker retired and every answer it gave was marked — its re-grants revoked, its session archived, its record kept. */
  const retireDoubles = async (tend: Tend<DayDraw>, sessions: readonly SessionSummary[], workers: DayWorkerFeed): Promise<void> => {
    const book = await readDoubleClaimBook(root)
    for (const retiring of retiringDoublesOf(book, workers, await answeredClaims(tend, book))) {
      for (const grant of (book.undoGrants ?? []).filter((entry) => entry.doubleId === retiring.doubleId && entry.state === "active")) await revokeUndoGrant(tend, grant)
      if (sessions.some((session) => session.id === retiring.doubleId)) await tend.sessions.archive(retiring.doubleId)
      await retireReviewerOf(tend, sessions, book, retiring.doubleId)
      await changeDoubleBook(root, (current) => markDoubleRetired(current, { ...retiring, at: new Date(now()).toISOString() }))
      await ports.logging(`Double retired · ${workerTitleIn(book, retiring.workerId)}`)
    }
  }
  const observe = async (tend: Tend<DayDraw>, sessions: readonly SessionSummary[], workers: DayWorkerFeed): Promise<void> => {
    if (!ports.isOn) return
    const claimed = await inTurn(async () => {
      const setAside = setAsideProposalsOf(await readDoubleClaimBook(root))
      const state = await ports.loadState()
      const open = ticketSuggestionsOf(state, workers).filter((suggestion) => !setAside.has(suggestion.ticket.proposalId))
      const blockers = runningNewBlockersOf(state, await ports.eligibility()).map((blocker) => ({ workerId: blocker.workerId, slot: blocker.slot, workerTitle: blocker.title, at: blocker.at, blocker: blocker.reason }))
      return claimAndSave(root, workers, await openWindow(), open, blockers)
    })
    await closeDoubles(tend, sessions, claimed.book)
    await quietly(revokeUndoGrants(tend))
    await quietly(retireDoubles(tend, sessions, workers))
    const window = await openWindow()
    if (window === undefined) return
    const book = await readDoubleClaimBook(root)
    await dispatchDoubleClaims({
      dayId,
      workersId,
      sessions,
      spawn: (workerId) => tend.sessions.spawn({ displayName: `Double · ${workerId}`, refs: [{ kind: DOUBLE_REF_KIND, id: workerId }], conversation: {} }),
      rememberDouble: (workerId, epoch, doubleId) => assignDoubleAndSave(root, workerId, epoch, doubleId).then(() => undefined),
      mint: (input) => inTurn(async () => (await isEpochOpen(input.epoch))
        ? tend.grants.mint({ sessionId: input.sessionId, for: "user", resources: input.resources, operations: input.operations, epoch: input.grantEpoch, review: "issuer" })
        : null),
      sendWhileOpen: (epoch, input) => sendWhileOpen(tend, epoch, input),
      isOpen: isEpochOpen,
    }, book, window.epoch, await answeredClaims(tend, book))
    await quietly(nudgeDoubles(tend, sessions, workers, window.epoch))
  }
  /** What Night leaves when it is over — on its hour, on Day or on Back: the doubles' grants closed and their escalations suppressed, as Back leaves them. */
  const handOver = async (tend: Tend<DayDraw>, sessions: readonly SessionSummary[]): Promise<void> => {
    await closeDoubles(tend, sessions, await readDoubleClaimBook(root))
    await suppressClosedDoubleEscalations(root, (await openWindow())?.epoch, new Date(now()).toISOString())
  }
  /** A double's filing (needs-you rulings): only the double Day handed that proposal's claim, for its own Worker; what it asked Backlog saved beside the claim before the request opens. Brian's own press passes untouched. */
  const fileForDouble = async (ctx: ActionProps, kind: DoubleTicket["kind"], proposalId: string, requestId: string): Promise<void> => {
    const caller = ctx.caller
    if (caller.kind === "user") return
    const claim = ticketClaimFor(await readDoubleClaimBook(root), caller.sessionId, kind, proposalId)
    if (claim === undefined || !isDoubleOf(ctx.sessions, caller.sessionId, claim.sessionId)) throw new Error("A double files only a ticket its own Worker suggested, under the claim Day handed it.")
    await changeDoubleBook(root, (book) => recordTicketAsked(book, claim.id, requestId))
  }
  /** Change on a filed ticket, or its double's undo: the withdraw saved, then asked of Backlog by its key; a withdraw already asked is not asked twice. */
  const withdrawing = async (tend: Tend<DayDraw>, claimId: string): Promise<void> => {
    const asked = askTicketWithdraw(await readDoubleClaimBook(root), claimId)
    if (asked.opening === null) return
    await changeDoubleBook(root, (book) => askTicketWithdraw(book, claimId).book)
    await tend.requests.open({ to: backlogId, ...asked.opening })
    await ports.logging(`Asked Backlog to withdraw ${ticketFilingOf(asked.book, claimId)?.key ?? ""}`)
  }
  /** The withdraws the book asked that the daemon no longer holds, opened again under their ids. */
  const reopenTicketWithdraws = async (tend: Tend<DayDraw>, asked: readonly StationRequest[]): Promise<void> => {
    const openings = ticketWithdrawOpeningsOf(await readDoubleClaimBook(root)).filter((opening) => !asked.some((request) => request.id === opening.id))
    for (const opening of openings) await quietly(tend.requests.open({ to: backlogId, ...opening }))
  }
  const catchUpIn = (book: DoubleClaimBook, workers: DayWorkerFeed, at: Instant, epoch: string): DrawnCatchUp => catchUpOf(book, windowCalls(book, epoch), workers, clock, at, epoch, workersId, dayId)
  /** Needs-you rulings: Catch up keeps every AFK window's answers until each Stands or is Changed; what waits is the last window's, as it was. */
  const catchUpAcross = (book: DoubleClaimBook, state: State, last: string, workers: DayWorkerFeed): DrawnCatchUp => {
    const at = now()
    const current = catchUpIn(book, workers, at, last)
    const unreviewed = new Set(book.decisions.filter((decision) => !book.reviewed.includes(decision.claimId)).map((decision) => decision.claimId))
    const earlier = [...new Set(book.claims.filter((claim) => claim.epoch !== last && unreviewed.has(claim.id)).map((claim) => claim.epoch))]
    const answered = [...earlier.flatMap((epoch) => catchUpIn(book, workers, at, epoch).answered), ...current.answered]
    const windowOf = (epoch: string): DrawnCatchUpWindow[] => {
      const window = state.afk.find((each) => each.epoch === epoch)
      if (window === undefined) return []
      const end = window.to ?? at
      const day = clock.dayOf(window.from) === clock.dayOf(at) ? "" : `${clock.dateOf(window.from)} `
      return [{ id: epoch, spanLabel: `${day}${clock.timeOf(window.from)}–${clock.timeOf(end)}`, from: window.from }]
    }
    return { ...current, answered, windows: [...earlier, last].flatMap(windowOf) }
  }
  const recordFor = async (tend: Tend<DayDraw>, state: State, workers: DayWorkerFeed, askedDay = clock.dayOf(now())): Promise<DoubleRecord> => {
    const window = state.afk.at(-1)
    const hasAssistantGrants = state.assistant.grants.length > 0
    if (window === undefined && !hasAssistantGrants) return { catchUp: EMPTY_CATCH_UP, log: [], logDays: [], hasHandover: false }
    const book = await readDoubleClaimBook(root)
    if (book.claims.length > 0) await syncCalls(tend)
    else if (hasAssistantGrants) await quietly(syncCalls(tend))
    const today = clock.dayOf(now())
    const logDay = askedDay > today ? today : askedDay
    const calls = grantCalls.forDay(logDay)
    return {
      catchUp: window === undefined ? EMPTY_CATCH_UP : catchUpAcross(book, state, window.epoch, workers),
      log: [...doubleLogEntries(book, calls, dayId, workersId), ...assistantLogEntries(calls, workerTitlesOf(workers))],
      logDays: grantCalls.dayCounts(),
      hasHandover: book.decisions.length > 0,
    }
  }
  /** Catch up for one AFK window — a night's —, read from the journal. */
  const catchUpOfWindow = async (tend: Tend<DayDraw>, workers: DayWorkerFeed, epoch: string): Promise<DrawnCatchUp> => {
    const book = await readDoubleClaimBook(root)
    if (book.claims.length > 0) await syncCalls(tend)
    return catchUpIn(book, workers, now(), epoch)
  }
  const reviewQueue = createReviewQueue()
  /** What a checker is told of a worker at review time: its title and question from Workers' feed, and the double's brief. */
  const workerStationOf = async (workerId: string): Promise<ReviewStation> => {
    const feed = await ports.currentWorkers()
    const fact = everyWorkerOf(feed.workers).find((worker) => worker.sessionId === workerId)
    return { workerTitle: fact?.title ?? workerId, question: fact?.hand ?? "", brief: doubleBriefOf(await ports.loadState(), feed, workerId, await ports.readItems()) }
  }
  /* The gate (Brian, 2026-09-30): every grant Day mints a double carries review "issuer", so each call it makes under one is judged here before it runs. */
  const reviewPortsOf = (tend: Tend<DayDraw>): ReviewPorts => ({
    tend, doors, budgetMs: ports.reviewBudgetMs, now, sleep: ports.sleep, queue: reviewQueue,
    readBook: () => readDoubleClaimBook(root),
    saveReview: (each) => saveDoubleReview(root, each).then(() => undefined),
    saveReviewer: (reviewer) => saveReviewer(root, reviewer).then(() => undefined),
    stationOf: async (claim) => {
      const station = await workerStationOf(claim.sessionId)
      return station.workerTitle === claim.sessionId ? { ...station, workerTitle: claim.workerTitle } : station
    },
    workerStationOf,
    noteFriction: ports.noteFriction,
  })
  const review = (tend: Tend<DayDraw>, request: GrantReviewRequest, sessions: readonly SessionSummary[]): Promise<GrantReviewVerdict> => reviewCall(reviewPortsOf(tend), request, sessions)
  /** A ticked act of the assistant's that reaches outside Tend or deletes (DAY-05 answer 3). */
  const reviewAct = (tend: Tend<DayDraw>, request: GrantReviewRequest, sessions: readonly SessionSummary[]): Promise<GrantReviewVerdict> => reviewAssistantAct(reviewPortsOf(tend), request, sessions)
  return { reviewAct, scheduleEscalations, observe, handOver, revokeUndoGrants, workerTitleIn, fileForDouble, withdrawing, reopenTicketWithdraws, recordFor, catchUpOfWindow, review }
}
