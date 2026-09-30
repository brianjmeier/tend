import { expect, test } from "bun:test"

import type { DayWorkerFeed, DayWorkerLifecycleFact } from "../lib/day-worker-feed"
import { EMPTY_STATE, type State } from "../memory"
import { claimTicketSuggestions, decodeDoubleClaimBook, EMPTY_DOUBLE_CLAIMS, grantEpochOf, settleClaim, type DoubleClaimBook, type TicketSuggestion } from "./claims"
import { askTicketWithdraw, hearTicketFilings, hearTicketWithdraws, recordTicketAsked, ticketClaimFor, ticketSuggestionsOf, ticketWithdrawOpeningsOf, ticketWordsOf } from "./tickets"

const at = (time: string): number => Date.parse(`2026-09-21T${time}:00Z`)
const window = { epoch: "afk-one", from: at("12:00") }
const fact = (sessionId: string, lifecycle: DayWorkerLifecycleFact["lifecycle"] = "running"): DayWorkerLifecycleFact => ({
  slot: `slot-${sessionId}`, sessionId, title: `Worker ${sessionId}`, work: "working", ownNeeds: false, word: "working", hand: "", at: null, lifecycle, children: [],
})
const feedOf = (...workers: DayWorkerLifecycleFact[]): DayWorkerFeed => ({ status: "fresh", at: at("12:30"), workers })
const north = (id: string, proposedBy: string, ticket: { title: string; filing: "suggested" | "asked" | "filed" | "refused"; note: string }, time = "12:10"): State["proposals"][number] =>
  ({ id, scope: { kind: "project", id: "p", name: "P" }, line: "A north", proposedBy, block: "b", at: at(time), ticket })
const suggestion: TicketSuggestion = { workerId: "w-1", slot: "slot-w-1", workerTitle: "Worker w-1", at: at("12:10"), ticket: { kind: "north", proposalId: "p-1", title: "File the notes" } }
const FILED = { state: "settled" as const, result: { item: { kind: "ticket", id: "t", key: "THE-9", title: "File the notes", isDone: false, url: "", repository: "" }, source: "S" }, at: "2026-09-21T12:20:00Z" }

const withFiledDecision = (): DoubleClaimBook => {
  const claimed = claimTicketSuggestions(EMPTY_DOUBLE_CLAIMS, [suggestion], window)
  const claim = { ...claimed.added[0]!, doubleId: "double-1" }
  return { ...claimed.book, claims: [claim] }
}

test("every unfiled ticket a standing worker suggested, on a north or a Goal suggestion, is one to claim; filed, refused and gone ones are not", () => {
  const state: State = {
    ...EMPTY_STATE,
    proposals: [
      north("p-1", "w-1", { title: "File the notes", filing: "suggested", note: "" }),
      north("p-2", "w-1", { title: "", filing: "suggested", note: "" }),
      north("p-3", "w-1", { title: "Filed already", filing: "filed", note: "THE-1" }),
      north("p-4", "w-gone", { title: "From a retired worker", filing: "suggested", note: "" }),
    ],
    goalProposals: [
      { id: "g-1", status: "pending", source: { worker: "w-2", slot: "slot-w-2", requestId: "r", block: "b" }, intent: { kind: "new", line: "A Goal" }, at: at("12:15"), ticket: { title: "Goal ticket", filing: "suggested", note: "", attempts: 0 } },
      { id: "g-2", status: "pending", source: { worker: "w-2", slot: "slot-w-2", requestId: "r", block: "b" }, intent: { kind: "new", line: "Refused" }, at: at("12:15"), ticket: { title: "Refused before", filing: "suggested", note: "Backlog unavailable", attempts: 1 } },
    ],
  }
  const feed = feedOf(fact("w-1"), fact("w-2"), fact("w-gone", "retired"))
  expect(ticketSuggestionsOf(state, feed)).toEqual([
    { workerId: "w-1", slot: "slot-w-1", workerTitle: "Worker w-1", at: at("12:10"), ticket: { kind: "north", proposalId: "p-1", title: "File the notes" } },
    { workerId: "w-2", slot: "slot-w-2", workerTitle: "Worker w-2", at: at("12:15"), ticket: { kind: "goal", proposalId: "g-1", title: "Goal ticket" } },
  ])
  expect(ticketSuggestionsOf(state, { ...feed, status: "stale" })).toEqual([])
})

test("a suggestion is claimed once per window, with a grant epoch of its own, and survives the book's round trip", () => {
  const first = claimTicketSuggestions(EMPTY_DOUBLE_CLAIMS, [suggestion], window)
  expect(first.added).toHaveLength(1)
  expect(first.added[0]).toMatchObject({ lifecycle: "ticket-suggested", sessionId: "w-1", ticket: suggestion.ticket })
  expect(first.added[0]!.mailBody).toContain("proposal p-1")
  expect(grantEpochOf(first.added[0]!)).not.toBe(window.epoch)
  expect(grantEpochOf(first.added[0]!).length).toBeLessThanOrEqual(128)
  expect(claimTicketSuggestions(first.book, [suggestion], window).added).toEqual([])
  expect(claimTicketSuggestions(first.book, [suggestion], undefined).added).toEqual([])
  expect(decodeDoubleClaimBook(JSON.parse(JSON.stringify(first.book)))).toEqual(first.book)
})

test("a suggestion from before AFK, still unfiled, is the double's once the window opens — once per window, and again in the next", () => {
  const before = { ...suggestion, at: at("09:30"), ticket: { ...suggestion.ticket, proposalId: "p-old" } }
  const first = claimTicketSuggestions(EMPTY_DOUBLE_CLAIMS, [before], window)
  expect(first.added).toMatchObject([{ epoch: "afk-one", lifecycle: "ticket-suggested", ticket: before.ticket }])
  expect(claimTicketSuggestions(first.book, [before], window).added).toEqual([])
  const next = claimTicketSuggestions(first.book, [before], { epoch: "afk-two", from: at("15:00") })
  expect(next.added).toMatchObject([{ epoch: "afk-two", ticket: before.ticket }])
  expect(next.added[0]!.id).not.toBe(first.added[0]!.id)
})

test("a held ticket carries no timed default: it stays Brian's to file", () => {
  const book = withFiledDecision()
  const claim = book.claims[0]!
  const held = { claimId: claim.id, workerId: "w-1", outcome: "held" as const, question: "File it?", options: [], answer: "", reason: "Not the Goal.", undo: "", reach: "local" as const }
  expect(settleClaim(book, held, "double-1", "2026-09-21T12:20:00Z").escalations).toEqual([])
  expect(() => settleClaim(book, { ...held, proposedDefault: "File it anyway.", inputRevision: 1 }, "double-1", "2026-09-21T12:20:00Z")).toThrow("malformed")
})

test("only the double handed the claim finds it, and only until it decided", () => {
  const book = withFiledDecision()
  const claim = book.claims[0]!
  expect(ticketClaimFor(book, "double-1", "north", "p-1")?.id).toBe(claim.id)
  expect(ticketClaimFor(book, "double-2", "north", "p-1")).toBeUndefined()
  expect(ticketClaimFor(book, "double-1", "goal", "p-1")).toBeUndefined()
  const decided = settleClaim(book, { claimId: claim.id, workerId: "w-1", outcome: "answered", question: "File it?", options: [], answer: "Filed.", reason: "Goal.", undo: "Withdraw.", reach: "local",
    performedOperation: "actions.day.fileProposalTicket", performedInputJson: "{\"id\":\"p-1\"}" }, "double-1", "2026-09-21T12:20:00Z")
  expect(ticketClaimFor(decided, "double-1", "north", "p-1")).toBeUndefined()
})

test("Backlog's answer gives the filing its key, Change asks the withdraw once, and its answer is heard", () => {
  const claim = withFiledDecision().claims[0]!
  const asked = recordTicketAsked(withFiledDecision(), claim.id, "file-p-1")
  expect(recordTicketAsked(asked, claim.id, "file-p-1")).toBe(asked)
  expect(ticketWordsOf(claim, asked.tickets![0])).toEqual({ question: 'Ticket suggested: "File the notes"', answer: "Filing asked of Backlog", undo: "", key: "" })
  expect(() => askTicketWithdraw(asked, claim.id)).toThrow("Backlog has not filed that ticket yet")
  const filed = hearTicketFilings(asked, new Map([["file-p-1", FILED]]))
  expect(filed.tickets).toEqual([{ claimId: claim.id, requestId: "file-p-1", key: "THE-9", refusal: "", withdraw: "" }])
  expect(ticketWordsOf(claim, filed.tickets![0]).answer).toBe("Filed THE-9 for you")
  expect(hearTicketFilings(filed, new Map([["file-p-1", FILED]]))).toBe(filed)
  const withdraw = askTicketWithdraw(filed, claim.id)
  expect(withdraw.opening).toEqual({ id: `withdraw-${claim.id}`, kind: "withdraw-ticket", input: { key: "THE-9" } })
  expect(askTicketWithdraw(withdraw.book, claim.id).opening).toBeNull()
  expect(ticketWithdrawOpeningsOf(withdraw.book)).toEqual([withdraw.opening!])
  expect(ticketWordsOf(claim, withdraw.book.tickets![0])).toMatchObject({ answer: "Filed THE-9 for you · withdrawing", undo: "" })
  const heard = hearTicketWithdraws(withdraw.book, new Map([[`withdraw-${claim.id}`, { state: "refused", refusal: "Not filed for Day.", at: "2026-09-21T12:30:00Z" }]]))
  expect(heard).toMatchObject({ heard: [`withdraw-${claim.id}`], lines: ["Backlog did not withdraw THE-9 · Not filed for Day."] })
  expect(heard.book.tickets![0]!.withdraw).toBe("refused")
  expect(askTicketWithdraw(heard.book, claim.id).opening).not.toBeNull()
  expect(decodeDoubleClaimBook(JSON.parse(JSON.stringify(heard.book))).tickets).toEqual(heard.book.tickets)
})

test("a filing Backlog refused reads as its refusal, with nothing to take back", () => {
  const claim = withFiledDecision().claims[0]!
  const refused = hearTicketFilings(recordTicketAsked(withFiledDecision(), claim.id, "file-p-1"), new Map([["file-p-1", { state: "refused", refusal: "The tracker is down.", at: "2026-09-21T12:20:00Z" }]]))
  expect(ticketWordsOf(claim, refused.tickets![0])).toEqual({ question: 'Ticket suggested: "File the notes"', answer: "Backlog did not file it: The tracker is down.", undo: "", key: "" })
})
