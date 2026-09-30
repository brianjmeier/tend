// tidy.ts — Day's side of tidying the workers (Q9; rulings 9, 10 and 12, 2026-09-30). Folders are Workers': the assistant files a worker, makes a folder or renames one by proposing it, and Workers applies each at once; a fresh start, an archive and a clone's deletion wait on Workers' page for Brian's confirmation, row by row — Day draws none of them. Day asks Workers once with a `tidy` request and writes to its Log what it asked and, from the answer, what became of each. Each proposal's id is its kind and what it names, and the request's id is its input's, so a retried proposal reopens the request Workers already holds and a proposal Brian dismissed is not raised again. Imports lib/day-worker-feed, lib/tidy-requests, stable-id; types from lib/request-pass. No Tend import; nothing here reaches node.

import type { DayWorkerFeed, DayWorkerFolder, DayWorkerLifecycleFact } from "./lib/day-worker-feed"
import { decodeTidied, decodeTidy, tidyOf, TIDY_KINDS, type ConfirmedKind, type ConfirmedProposal, type Tidy, type TidyKind, type TidyProposal, type TidyResult } from "./lib/tidy-requests"
import type { Outcome } from "./lib/request-pass"
import { stableIdOf } from "./stable-id"

/** What the assistant hands proposeTidy: a kind, what it names — a worker, a folder, a name — and its reason. */
export type TidyInput = { kind: string; workerId?: string; folder?: string; name?: string; reason: string }
/** The request Day opens with Workers: its id, its input, and the Log's words for it. */
export type TidyAsk = { requestId: string; input: Tidy; words: string }

const PROPOSAL_ID_AT_MOST = 128

const refuse = (reason: string): never => { throw new Error(reason) }

const isTidyKind = (value: string): value is TidyKind => TIDY_KINDS.some((kind) => kind === value)

const flatten = (facts: readonly DayWorkerLifecycleFact[]): DayWorkerLifecycleFact[] => facts.flatMap((fact) => [fact, ...flatten(fact.children)])

const isNamedBy = (workerId: string) => (fact: DayWorkerLifecycleFact): boolean => fact.slot === workerId || fact.sessionId === workerId

/** A proposal's id: its kind and what it names; one too long to carry whole is carried by its stable id. */
export const proposalIdOf = (kind: TidyKind, named: string): string => {
  const whole = `${kind}:${named}`
  return whole.length <= PROPOSAL_ID_AT_MOST ? whole : `${kind}:${stableIdOf(named)}`
}

const SHAPES: Record<TidyKind, string> = {
  fresh: "fresh names workerId",
  archive: "archive names workerId",
  deleteClone: "deleteClone names workerId",
  file: "file names workerId and folder",
  newFolder: "newFolder names name",
  renameFolder: "renameFolder names folder and name",
}

const given = (kind: TidyKind, value: string | undefined): string => (value === undefined || value.trim() === "" ? refuse(`${SHAPES[kind]}.`) : value)

type Titles = (workerId: string) => string

const standingWorker = (feed: DayWorkerFeed, workerId: string): string => {
  if (feed.status === "missing") return refuse("Workers has published no workers yet: there is no worker to tidy.")
  const fact = flatten(feed.workers).find(isNamedBy(workerId)) ?? refuse(`${workerId} is not a worker in Workers' feed; read the workers again.`)
  return fact.title
}

/** Each kind's proposal from the assistant's input, what it names checked by an `if`: a worker standing in Workers' feed, the words a folder act needs. */
const PROPOSALS: { readonly [K in TidyKind]: (input: TidyInput, feed: DayWorkerFeed) => TidyProposal } = {
  fresh: (input, feed) => confirmed("fresh", input, feed),
  archive: (input, feed) => confirmed("archive", input, feed),
  deleteClone: (input, feed) => confirmed("deleteClone", input, feed),
  file: (input, feed) => {
    const workerId = given("file", input.workerId)
    standingWorker(feed, workerId)
    return { id: proposalIdOf("file", workerId), kind: "file", workerId, folder: given("file", input.folder), reason: input.reason }
  },
  newFolder: (input) => {
    const name = given("newFolder", input.name)
    return { id: proposalIdOf("newFolder", name), kind: "newFolder", name, reason: input.reason }
  },
  renameFolder: (input) => {
    const folder = given("renameFolder", input.folder)
    return { id: proposalIdOf("renameFolder", folder), kind: "renameFolder", folder, name: given("renameFolder", input.name), reason: input.reason }
  },
}

const confirmed = (kind: "fresh" | "archive" | "deleteClone", input: TidyInput, feed: DayWorkerFeed): TidyProposal => {
  const workerId = given(kind, input.workerId)
  standingWorker(feed, workerId)
  return { id: proposalIdOf(kind, workerId), kind, workerId, reason: input.reason }
}

type ProposalOf<K extends TidyKind> = K extends ConfirmedKind ? ConfirmedProposal : Extract<TidyProposal, { kind: K }>

/** A proposal in the Log's words, each worker by its title as Workers' feed names it. */
const WORDS: { readonly [K in TidyKind]: (proposal: ProposalOf<K>, titleOf: Titles) => string } = {
  fresh: (proposal, titleOf) => `start ${titleOf(proposal.workerId)} fresh`,
  archive: (proposal, titleOf) => `archive ${titleOf(proposal.workerId)}`,
  deleteClone: (proposal, titleOf) => `delete the clone of ${titleOf(proposal.workerId)}`,
  file: (proposal, titleOf) => `file ${titleOf(proposal.workerId)} in ${proposal.folder}`,
  newFolder: (proposal) => `make the folder ${proposal.name}`,
  renameFolder: (proposal) => `rename the folder ${proposal.folder} to ${proposal.name}`,
}

const wordsOf = (proposal: TidyProposal, titleOf: Titles): string => (WORDS[proposal.kind] as (proposal: TidyProposal, titleOf: Titles) => string)(proposal, titleOf)

const titlesIn = (feed: DayWorkerFeed): Titles => {
  const facts = feed.status === "missing" ? [] : flatten(feed.workers)
  return (workerId) => facts.find(isNamedBy(workerId))?.title ?? workerId
}

type KnownFolder = Pick<DayWorkerFolder, "id" | "name">

const oneLine = (value: string): string => value.replace(/\s+/gu, " ").trim()

/** Workers matches a folder by its id, or by its name ignoring case; Day's check reads a name the same way. */
const isFolderNamed = (named: string) => (folder: KnownFolder): boolean =>
  folder.id === named || oneLine(folder.name).localeCompare(oneLine(named), undefined, { sensitivity: "accent" }) === 0

const namedFolderOf = (proposal: TidyProposal): string | null => ("folder" in proposal ? proposal.folder : null)
const madeFolderOf = (proposal: TidyProposal): string | null => ("name" in proposal ? proposal.name : null)

const noFolderReason = (named: string, known: readonly KnownFolder[]): string =>
  known.length === 0
    ? `No folder is called ${named}: Workers has no folders yet; make one first with newFolder.`
    : `No folder is called ${named}; Workers has ${known.map((folder) => folder.name).join(", ")}. To use a new one, make it first with newFolder in the same tidy.`

/** Brian's ruling (Workers publishes its folders): a folder a proposal names must be one the feed lists, or one this tidy made or renamed to before it. A feed from before folders were published leaves the check to Workers. */
const checkFolders = (listed: readonly DayWorkerFolder[] | undefined, proposals: readonly TidyProposal[]): void => {
  if (listed === undefined) return
  proposals.reduce((known: KnownFolder[], proposal) => {
    const named = namedFolderOf(proposal)
    if (named !== null && !known.some(isFolderNamed(named))) refuse(noFolderReason(named, known))
    const made = madeFolderOf(proposal)
    return made === null ? known : [...known, { id: made, name: made }]
  }, listed.map(({ id, name }) => ({ id, name })))
}

/** The assistant's proposals as one `tidy` request, each checked by an `if`: a kind Workers takes, what it names standing or given. */
export const tidyAskOf = (feed: DayWorkerFeed, proposals: readonly TidyInput[]): TidyAsk => {
  const named = proposals.map((proposal) => {
    if (!isTidyKind(proposal.kind)) return refuse(`${proposal.kind} is not a tidy Workers takes: ${TIDY_KINDS.join(", ")}.`)
    return PROPOSALS[proposal.kind](proposal, feed)
  })
  const input = tidyOf(named)
  checkFolders(feed.folders, input.proposals)
  const titleOf = titlesIn(feed)
  return { requestId: `tidy-${stableIdOf(JSON.stringify(input))}`, input, words: `Day proposed a tidy · ${input.proposals.map((proposal) => wordsOf(proposal, titleOf)).join(" · ")}` }
}

const RESULT_WORDS: { readonly [K in TidyResult["state"]]: (words: string, result: Extract<TidyResult, { state: K }>) => string } = {
  applied: (words) => `Workers did it · ${words}`,
  pending: (words) => `Waits on Brian on Workers' page · ${words}`,
  refused: (words, result) => `Workers refused · ${words} · ${result.reason}`,
}

const resultLineOf = (proposals: readonly TidyProposal[], titleOf: Titles) => (result: TidyResult): string => {
  const proposal = proposals.find((each) => each.id === result.id)
  const words = proposal === undefined ? result.id : wordsOf(proposal, titleOf)
  return (RESULT_WORDS[result.state] as (words: string, result: TidyResult) => string)(words, result)
}

/** Ruling 12: the Log's lines for Workers' answer to a tidy — one per proposal, applied, waiting on Brian or refused saying why — or its refusal of the whole. */
export const tidyHeardOf = (request: { input: unknown; outcome: Exclude<Outcome<unknown>, { state: "pending" }> }, feed: DayWorkerFeed): string[] => {
  if (request.outcome.state === "refused") return [`Workers refused Day's tidy · ${request.outcome.refusal}`]
  const tidied = decodeTidied(request.outcome.result)
  if (tidied === null) return ["Workers answered Day's tidy with something that is not an answer."]
  const asked = decodeTidy(request.input)
  return tidied.results.map(resultLineOf(asked === null ? [] : asked.proposals, titlesIn(feed)))
}
