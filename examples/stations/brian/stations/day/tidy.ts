// tidy.ts — Day's side of tidying the workers (Q9, 2026-09-30). Stop, archive and delete-clone are proposals: the assistant names them, Day asks Workers once with a `tidy` request, and Brian confirms each row on Workers' page — Day draws none of them. Each proposal's id is its kind and worker, and the request's id is its input's, so a retried proposal reopens the request Workers already holds and a proposal Brian dismissed is not raised again. Filing into folders is not here: the assistant does that itself under its shelf grant. Imports lib/day-worker-feed, lib/tidy-requests, stable-id; types from lib/request-pass. No Tend import; nothing here reaches node.

import type { DayWorkerFeed, DayWorkerLifecycleFact } from "./lib/day-worker-feed"
import { decodeTidied, tidyOf, TIDY_KINDS, type Tidy, type TidyKind } from "./lib/tidy-requests"
import type { Outcome } from "./lib/request-pass"
import { stableIdOf } from "./stable-id"

export type TidyInput = { kind: string; workerId: string; reason: string }
/** The request Day opens with Workers: its id, its input, and the Log's words for it. */
export type TidyAsk = { requestId: string; input: Tidy; words: string }

const PROPOSAL_ID_AT_MOST = 128

const refuse = (reason: string): never => { throw new Error(reason) }

const isTidyKind = (value: string): value is TidyKind => TIDY_KINDS.some((kind) => kind === value)

const flatten = (facts: readonly DayWorkerLifecycleFact[]): DayWorkerLifecycleFact[] => facts.flatMap((fact) => [fact, ...flatten(fact.children)])

const isNamedBy = (workerId: string) => (fact: DayWorkerLifecycleFact): boolean => fact.slot === workerId || fact.sessionId === workerId

/** A proposal's id, its kind and the worker it names; a worker id too long to carry whole is carried by its stable id. */
export const proposalIdOf = (kind: TidyKind, workerId: string): string => {
  const whole = `${kind}:${workerId}`
  return whole.length <= PROPOSAL_ID_AT_MOST ? whole : `${kind}:${stableIdOf(workerId)}`
}

const WORDS: Record<TidyKind, string> = { stop: "stop", archive: "archive", deleteClone: "delete the clone of" }

/** The assistant's proposals as one `tidy` request, each checked by an `if`: a kind Workers takes, a worker standing in Workers' feed. */
export const tidyAskOf = (feed: DayWorkerFeed, proposals: readonly TidyInput[]): TidyAsk => {
  if (feed.status === "missing") return refuse("Workers has published no workers yet: there is nothing to tidy.")
  const facts = flatten(feed.workers)
  const named = proposals.map((proposal) => {
    if (!isTidyKind(proposal.kind)) return refuse(`${proposal.kind} is not a tidy Workers takes: stop, archive or deleteClone.`)
    const fact = facts.find(isNamedBy(proposal.workerId)) ?? refuse(`${proposal.workerId} is not a worker in Workers' feed; read the workers again.`)
    return { proposal: { id: proposalIdOf(proposal.kind, proposal.workerId), kind: proposal.kind, workerId: proposal.workerId, reason: proposal.reason }, title: fact.title }
  })
  const input = tidyOf(named.map((each) => each.proposal))
  const words = named.map((each) => `${WORDS[each.proposal.kind]} ${each.title}`).join(" · ")
  return { requestId: `tidy-${stableIdOf(JSON.stringify(input))}`, input, words: `Day proposed a tidy · ${words}` }
}

/** The Log's words for Workers' answer to a tidy. */
export const tidyHeardOf = (outcome: Exclude<Outcome<unknown>, { state: "pending" }>): string => {
  if (outcome.state === "refused") return `Workers refused Day's tidy · ${outcome.refusal}`
  const tidied = decodeTidied(outcome.result)
  if (tidied === null) return "Workers answered Day's tidy with something that is not an answer."
  return `Workers shows ${tidied.accepted} of Day's tidy ${tidied.accepted === 1 ? "proposal" : "proposals"} for Brian to confirm`
}
