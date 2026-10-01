import { join } from "node:path"

import { ensurePrivateDirectory, readPrivateJson, stateRoot, syncPrivateDirectory, writePrivateJson } from "../lib/private-state"
import { assignDouble, claimBlockers, claimSignals, claimTicketSuggestions, decodeDoubleClaimBook, EMPTY_DOUBLE_CLAIMS, finishDoubleEscalation, markDoubleEpochClosed, recordReview, reviewDoubleAnswers, settleClaim, withReviewer, type DoubleClaimBook, type DoubleDecisionInput, type DoubleReview, type BlockerSuggestion, type Reviewer, type TicketSuggestion } from "./claims"
import type { AfkWindow } from "../afk"
import type { DayWorkerFeed } from "../lib/day-worker-feed"

const FILE = "double-claims.json"
const PRIVATE = "Day's double claim root is not private owned state."
const SHAPE = "Day's double claims are malformed."
const queues = new Map<string, Promise<void>>()

export const dayDoubleRoot = (environment: Readonly<Record<string, string | undefined>> = process.env, namespace = "day"): string =>
  stateRoot(environment, namespace, "doubles")

export const readDoubleClaimBook = async (root: string): Promise<DoubleClaimBook> => {
  const directory = await ensurePrivateDirectory(root, PRIVATE)
  const value = await readPrivateJson(join(directory, FILE), { maxBytes: 4 * 1_048_576, stateError: PRIVATE, shapeError: SHAPE })
  return value === undefined ? EMPTY_DOUBLE_CLAIMS : decodeDoubleClaimBook(value)
}

export const saveDoubleClaimBook = async (root: string, book: DoubleClaimBook): Promise<void> => {
  const directory = await ensurePrivateDirectory(root, PRIVATE)
  await writePrivateJson(directory, FILE, book)
  await syncPrivateDirectory(directory, PRIVATE)
}

const updateBook = async <T>(root: string, change: (book: DoubleClaimBook) => { book: DoubleClaimBook; answer: T }): Promise<T> => {
  const previous = queues.get(root) ?? Promise.resolve()
  let release!: () => void
  const turn = new Promise<void>((resolve) => { release = resolve })
  const queued = previous.then(() => turn)
  queues.set(root, queued)
  await previous
  try {
    const before = await readDoubleClaimBook(root)
    const changed = change(before)
    if (changed.book !== before) await saveDoubleClaimBook(root, changed.book)
    return changed.answer
  } finally {
    release()
    if (queues.get(root) === queued) queues.delete(root)
  }
}

/** Persist newly claimed signals — rests, and the tickets Workers suggested — before returning them to any work scheduler. */
export const claimAndSave = (root: string, feed: DayWorkerFeed, openWindow: Pick<AfkWindow, "epoch" | "from"> | undefined, suggestions: readonly TicketSuggestion[] = [], blockers: readonly BlockerSuggestion[] = []) =>
  updateBook(root, (book) => {
    const rests = claimSignals(book, feed, openWindow)
    const tickets = claimTicketSuggestions(rests.book, suggestions, openWindow)
    const blocked = claimBlockers(tickets.book, blockers, openWindow)
    return { book: blocked.book, answer: { book: blocked.book, added: [...rests.added, ...tickets.added, ...blocked.added] } }
  })

/** One pure change over the book in its turn, saved only when it changed. */
export const changeDoubleBook = (root: string, change: (book: DoubleClaimBook) => DoubleClaimBook) =>
  updateBook(root, (book) => {
    const changed = change(book)
    return { book: changed, answer: changed }
  })

/** Persist the double's identity before an epoch can mint authority or send mail. */
export const assignDoubleAndSave = (root: string, workerId: string, epoch: string, doubleId: string) =>
  updateBook(root, (book) => {
    const assigned = assignDouble(book, workerId, epoch, doubleId)
    return { book: assigned, answer: assigned }
  })

/** A double's optional account is durable before its action returns. The
 * daemon's grant journal is the fact of which calls took place. */
export const recordDoubleDecision = (root: string, input: DoubleDecisionInput, doubleId: string, recordedAt: string) =>
  updateBook(root, (book) => {
    const settled = settleClaim(book, input, doubleId, recordedAt)
    return { book: settled, answer: settled }
  })

/** Called only after the daemon has confirmed epoch revocation. */
export const closeDoubleEpoch = (root: string, workerId: string, epoch: string) =>
  updateBook(root, (book) => {
    const closed = markDoubleEpochClosed(book, workerId, epoch)
    return { book: closed, answer: closed }
  })

export const standDoubleAnswers = (root: string, claimIds: readonly string[], answered: ReadonlySet<string>) =>
  updateBook(root, (book) => {
    const reviewed = reviewDoubleAnswers(book, claimIds, answered)
    return { book: reviewed, answer: reviewed }
  })

export const recordDoubleEscalation = (root: string, claimId: string, state: "sent" | "suppressed", at: string) =>
  updateBook(root, (book) => {
    const changed = finishDoubleEscalation(book, claimId, state, at)
    return { book: changed, answer: changed }
  })

export const suppressClosedDoubleEscalations = (root: string, openEpoch: string | undefined, at: string) =>
  updateBook(root, (book) => {
    const closed = new Set(book.claims.filter((claim) => claim.epoch !== openEpoch).map((claim) => claim.id))
    let changed = book
    for (const escalation of book.escalations) if (closed.has(escalation.claimId)) {
      changed = finishDoubleEscalation(changed, escalation.claimId, "suppressed", at)
    }
    return { book: changed, answer: changed }
  })

/** The gate's review, saved before its verdict returns to the daemon. */
export const saveDoubleReview = (root: string, review: DoubleReview) =>
  updateBook(root, (book) => {
    const changed = recordReview(book, review)
    return { book: changed, answer: changed }
  })

/** A reviewer's checker and what it has seen, saved before its review is sent. */
export const saveReviewer = (root: string, reviewer: Reviewer) =>
  updateBook(root, (book) => {
    const changed = withReviewer(book, reviewer)
    return { book: changed, answer: changed }
  })
