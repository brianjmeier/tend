// tickets.ts — a ticket a Worker suggested while Brian is away (needs-you rulings, 2026-09-30): the suggestions Day holds on its Workers' north and Goal proposals, read as claims for each Worker's double; what the double's filing asked Backlog and what Backlog answered, kept beside its claim; and Change — or the double's own undo after Back — asking Backlog to withdraw it. Every transition is pure; the key is Backlog's, Day never touches the tracker. Imports lib/published-items and proposal; types from the rest. No Tend import.

import type { Asked, Opening } from "../asked"
import type { DayWorkerFeed, DayWorkerLifecycleFact } from "../lib/day-worker-feed"
import { decodeResolved, WITHDRAW_TICKET } from "../lib/published-items"
import type { State } from "../memory"
import { hasTicket } from "../proposal"
import type { DoubleClaimBook, DoubleSignal, DoubleTicket, DoubleTicketFiling, TicketSuggestion } from "./claims"

const flattened = (facts: readonly DayWorkerLifecycleFact[]): DayWorkerLifecycleFact[] => facts.flatMap((fact) => [fact, ...flattened(fact.children)])

const GONE: readonly DayWorkerLifecycleFact["lifecycle"][] = ["retired", "failed"]

const isUnfiled = (ticket: { filing: string; note: string }): boolean => ticket.filing === "suggested" && ticket.note === ""

/** Every ticket a standing Worker suggested and nobody filed yet, from Day's own proposals; a Worker gone from a fresh feed has no double to hand it to. */
export const ticketSuggestionsOf = (state: State, feed: DayWorkerFeed): TicketSuggestion[] => {
  if (feed.status !== "fresh") return []
  const workers = new Map(flattened(feed.workers).filter((fact) => fact.sessionId !== null && !GONE.includes(fact.lifecycle)).map((fact) => [fact.sessionId!, fact]))
  const suggestionOf = (workerId: string, at: number, ticket: DoubleTicket): TicketSuggestion[] => {
    const worker = workers.get(workerId)
    return worker === undefined ? [] : [{ workerId, slot: worker.slot, workerTitle: worker.title, at, ticket }]
  }
  const norths = state.proposals.filter((proposal) => hasTicket(proposal) && isUnfiled(proposal.ticket))
    .flatMap((proposal) => suggestionOf(proposal.proposedBy, proposal.at, { kind: "north", proposalId: proposal.id, title: proposal.ticket.title }))
  const goals = state.goalProposals.filter((proposal) => proposal.ticket !== null && isUnfiled(proposal.ticket))
    .flatMap((proposal) => suggestionOf(proposal.source.worker, proposal.at, { kind: "goal", proposalId: proposal.id, title: proposal.ticket!.title }))
  return [...norths, ...goals]
}

/** The claim a double files a ticket under: its own Worker's, for that proposal, still undecided. */
export const ticketClaimFor = (book: DoubleClaimBook, doubleId: string, kind: DoubleTicket["kind"], proposalId: string): DoubleSignal | undefined => {
  const decided = new Set(book.decisions.map((decision) => decision.claimId))
  return book.claims.find((claim) => claim.ticket?.kind === kind && claim.ticket.proposalId === proposalId && claim.doubleId === doubleId && !decided.has(claim.id))
}

export const ticketFilingOf = (book: DoubleClaimBook, claimId: string): DoubleTicketFiling | undefined => (book.tickets ?? []).find((filing) => filing.claimId === claimId)

/** What the double's filing asked Backlog, saved before the request opens so its answer is heard. The same ask again is the same filing. */
export const recordTicketAsked = (book: DoubleClaimBook, claimId: string, requestId: string): DoubleClaimBook => {
  const prior = ticketFilingOf(book, claimId)
  if (prior?.requestId === requestId) return book
  if (prior !== undefined && prior.key !== "") throw new Error("That suggested ticket is already filed.")
  const filing: DoubleTicketFiling = { claimId, requestId, key: "", refusal: "", withdraw: "" }
  return { ...book, tickets: [...(book.tickets ?? []).filter((entry) => entry.claimId !== claimId), filing] }
}

/** One tick's reading of Backlog's answers to the doubles' filings: the key it printed, or its refusal. Read before the request is forgotten. */
export const hearTicketFilings = (book: DoubleClaimBook, asked: Asked): DoubleClaimBook => {
  const heard = (book.tickets ?? []).map((filing): DoubleTicketFiling => {
    const outcome = asked.get(filing.requestId)
    if (filing.key !== "" || filing.refusal !== "" || outcome === undefined || outcome.state === "pending") return filing
    if (outcome.state === "refused") return { ...filing, refusal: outcome.refusal }
    const filed = decodeResolved(outcome.result)
    return filed.item === null ? { ...filing, refusal: "Nothing was filed." } : { ...filing, key: filed.item.key }
  })
  return heard.every((filing, index) => filing === book.tickets![index]) ? book : { ...book, tickets: heard }
}

export const withdrawRequestOfClaim = (claimId: string): string => `withdraw-${claimId}`

const openingOf = (filing: DoubleTicketFiling): Opening => ({ id: withdrawRequestOfClaim(filing.claimId), kind: WITHDRAW_TICKET, input: { key: filing.key } })

/** Change on a filed ticket, or the double's own undo: Backlog asked to take it back, once — asked again it is the same ask. */
export const askTicketWithdraw = (book: DoubleClaimBook, claimId: string): { book: DoubleClaimBook; opening: Opening | null } => {
  const filing = ticketFilingOf(book, claimId)
  if (filing === undefined || filing.key === "") throw new Error("Backlog has not filed that ticket yet; there is nothing to take back.")
  if (filing.withdraw === "asked" || filing.withdraw === "withdrawn") return { book, opening: null }
  const asked = { ...filing, withdraw: "asked" as const }
  return { book: { ...book, tickets: book.tickets!.map((entry) => (entry.claimId === claimId ? asked : entry)) }, opening: openingOf(asked) }
}

/** The withdraws still to reach Backlog: every one asked, whose request the daemon no longer holds. */
export const ticketWithdrawOpeningsOf = (book: DoubleClaimBook): Opening[] => (book.tickets ?? []).filter((filing) => filing.withdraw === "asked").map(openingOf)

/** Backlog's answers to the withdraws: each withdrawn, or refused with its words for Day's Log. Save, then forget `heard`. */
export const hearTicketWithdraws = (book: DoubleClaimBook, asked: Asked): { book: DoubleClaimBook; heard: string[]; lines: string[] } => {
  const answered = (book.tickets ?? []).flatMap((filing) => {
    const outcome = asked.get(withdrawRequestOfClaim(filing.claimId))
    return filing.withdraw !== "asked" || outcome === undefined || outcome.state === "pending" ? [] : [{ filing, outcome }]
  })
  if (answered.length === 0) return { book, heard: [], lines: [] }
  const settled = new Map(answered.map(({ filing, outcome }) => [filing.claimId, outcome.state === "refused" ? "refused" as const : "withdrawn" as const]))
  return {
    book: { ...book, tickets: book.tickets!.map((filing) => ({ ...filing, withdraw: settled.get(filing.claimId) ?? filing.withdraw })) },
    heard: answered.map(({ filing }) => withdrawRequestOfClaim(filing.claimId)),
    lines: answered.map(({ filing, outcome }) => (outcome.state === "refused" ? `Backlog did not withdraw ${filing.key} · ${outcome.refusal}` : `Backlog withdrew ${filing.key}, filed while you were away`)),
  }
}

/** How a ticket claim reads in Catch up: what was suggested, what Backlog made of the filing, and whether Change can still take it back. */
export const ticketWordsOf = (claim: DoubleSignal, filing: DoubleTicketFiling | undefined): { question: string; answer: string; undo: string; key: string } => {
  const question = `Ticket suggested: "${claim.ticket!.title}"`
  if (filing === undefined || filing.key === "" && filing.refusal === "") return { question, answer: "Filing asked of Backlog", undo: "", key: "" }
  if (filing.key === "") return { question, answer: `Backlog did not file it: ${filing.refusal}`, undo: "", key: "" }
  if (filing.withdraw === "withdrawn") return { question, answer: `Filed ${filing.key} for you · withdrawn`, undo: "", key: filing.key }
  if (filing.withdraw === "asked") return { question, answer: `Filed ${filing.key} for you · withdrawing`, undo: "", key: filing.key }
  return { question, answer: `Filed ${filing.key} for you`, undo: "withdraw", key: filing.key }
}

