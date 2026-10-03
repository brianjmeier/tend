
import { RETROSPECT, RETROSPECT_RECORDS_AT_MOST, STOP_RETROSPECT, decodeRetrospectAccepted, decodeRetrospectStopped, stopRequestOf, type StoppedRun, type FrictionEvidence, type FrictionRecord, type PublishedFinding, type Retrospect, type Retrospects, type StopRetrospect } from "./lib/friction"
import type { Outcome } from "./lib/request-pass"
import { clip, countWord, oneLine } from "./lib/text"
import { hopOf, sessionHop } from "./need-hops"
import type { Raw } from "./needs-you"
import type { DrawnNeedStation, DrawnPress, Hop } from "./presentation"
import { stableIdOf } from "./stable-id"

const HOUR = 3_600_000
const DAY = 24 * HOUR
const FACTS_FOR = DAY
const KEPT_FOR = 14 * DAY
const RECORDS_AT_MOST = 200
const LINE_AT_MOST = 200
const PROSE_AT_MOST = 1000

export type RetroProposal = { id: string; station: string; records: string[]; why: string; by: string; at: number; state: "proposed" | "asked" | "accepted" | "refused" | "stopping"; reason: string; run: string }
export type FrictionBook = { records: FrictionRecord[]; proposals: RetroProposal[] }
export const NO_FRICTION: FrictionBook = { records: [], proposals: [] }

const refuse = (reason: string): never => { throw new Error(reason) }


export const factsOf = (lines: readonly { at: number; what: string }[], now: number): FrictionEvidence[] =>
  lines.filter((line) => now - line.at <= FACTS_FOR && line.at <= now)
    .map((line) => ({ ref: `fact:${stableIdOf(`${line.at}\n${line.what}`)}`, at: line.at, headline: clip(oneLine(line.what), LINE_AT_MOST) }))

export const factsProseOf = (facts: readonly FrictionEvidence[]): string[] => facts.map((fact) => `${fact.ref} · ${new Date(fact.at).toISOString()} · ${fact.headline}`)


export type NoteInput = { station?: string; flow: string; step?: string; what: string; why: string; evidence?: readonly string[] }
export type NotePorts = { now: number; by: string; facts: readonly FrictionEvidence[]; newId: () => string; home: string }

const lineOrRefused = (value: string | undefined, refusal: string): string => {
  const line = oneLine(value ?? "")
  if (line === "" || line.length > LINE_AT_MOST) return refuse(refusal)
  return line
}

const proseOrRefused = (value: string, refusal: string): string => {
  const prose = value.trim()
  if (prose === "" || prose.length > PROSE_AT_MOST) return refuse(refusal)
  return prose
}

const evidenceOf = (facts: readonly FrictionEvidence[], refs: readonly string[]): FrictionEvidence[] =>
  [...new Set(refs)].map((ref) => facts.find((fact) => fact.ref === ref) ?? refuse(`Day holds no fact ${ref}; read frictionFacts for the ones it holds.`))

const keptRecords = (records: readonly FrictionRecord[], now: number): FrictionRecord[] => records.filter((record) => now - record.at < KEPT_FOR).slice(-RECORDS_AT_MOST)

export const noteFriction = (book: FrictionBook, input: NoteInput, ports: NotePorts): { book: FrictionBook; record: FrictionRecord } => {
  const record: FrictionRecord = {
    id: ports.newId(),
    station: input.station === undefined || input.station.trim() === "" ? ports.home : lineOrRefused(input.station, "A station is named by its id, one line."),
    flow: lineOrRefused(input.flow, `A friction record names its flow, one line of at most ${LINE_AT_MOST} characters.`),
    step: input.step === undefined ? "" : clip(oneLine(input.step), LINE_AT_MOST),
    what: proseOrRefused(input.what, `Say what felt wrong, at most ${PROSE_AT_MOST} characters.`),
    why: proseOrRefused(input.why, `Say why it felt wrong, at most ${PROSE_AT_MOST} characters.`),
    evidence: evidenceOf(ports.facts, input.evidence ?? []).slice(0, 8),
    by: ports.by,
    at: ports.now,
  }
  return { book: { ...book, records: keptRecords([...book.records, record], ports.now) }, record }
}


type Waiting = RetroProposal & { state: "proposed" | "refused" }
const isWaiting = (proposal: RetroProposal): proposal is Waiting => proposal.state === "proposed" || proposal.state === "refused"

export const proposeRetrospective = (book: FrictionBook, input: { station: string; records: readonly string[]; why: string }, ports: { now: number; by: string; newId: () => string }): { book: FrictionBook; id: string } => {
  const station = lineOrRefused(input.station, "A retrospective is on one station, by its id.")
  const ids = [...new Set(input.records)]
  if (ids.length === 0 || ids.length > RETROSPECT_RECORDS_AT_MOST) return refuse(`A retrospective names 1 to ${RETROSPECT_RECORDS_AT_MOST} friction records.`)
  for (const id of ids) {
    const record = book.records.find((each) => each.id === id) ?? refuse(`Day holds no friction record ${id}.`)
    if (record.station !== station) refuse(`${id} is about ${record.station}, not ${station}: propose a retrospective on ${record.station} for it.`)
  }
  if (book.proposals.some((proposal) => proposal.station === station && isWaiting(proposal))) return refuse(`A retrospective on ${station} already waits on Brian.`)
  const proposal: RetroProposal = { id: ports.newId(), station, records: ids, why: proseOrRefused(input.why, "Say why a retrospective, in a sentence."), by: ports.by, at: ports.now, state: "proposed", reason: "", run: "" }
  return { book: { ...book, proposals: [...book.proposals, proposal] }, id: proposal.id }
}

const proposalIn = (book: FrictionBook, id: string): RetroProposal => book.proposals.find((proposal) => proposal.id === id) ?? refuse("That retrospective is no longer proposed.")

export type RetrospectOpening = { id: string; kind: typeof RETROSPECT; input: Retrospect }

export type TitleOf = (station: string) => string

const openingOf = (book: FrictionBook, proposal: RetroProposal, titleOf: TitleOf): RetrospectOpening => ({
  id: proposal.id, kind: RETROSPECT,
  input: { station: proposal.station, title: titleOf(proposal.station), records: book.records.filter((record) => proposal.records.includes(record.id)), why: proposal.why },
})

const withProposal = (book: FrictionBook, changed: RetroProposal): FrictionBook => ({ ...book, proposals: book.proposals.map((each) => (each.id === changed.id ? changed : each)) })

export const takeRetrospective = (book: FrictionBook, id: string, now: number, titleOf: TitleOf): { book: FrictionBook; opening: RetrospectOpening } => {
  const proposal = proposalIn(book, id)
  if (!isWaiting(proposal)) return refuse("The Retrospective was already asked.")
  const asked: RetroProposal = { ...proposal, state: "asked", reason: "", at: now }
  return { book: withProposal(book, asked), opening: openingOf(book, asked, titleOf) }
}

export const dropRetrospective = (book: FrictionBook, id: string): FrictionBook => {
  const proposal = proposalIn(book, id)
  if (!isWaiting(proposal)) return refuse("The Retrospective was already asked; it stands on its page.")
  return { ...book, proposals: book.proposals.filter((each) => each.id !== id) }
}

type AwaitingRun = RetroProposal & { state: "asked" | "stopping" }
const isAwaitingRun = (proposal: RetroProposal): proposal is AwaitingRun => proposal.state === "asked" || (proposal.state === "stopping" && proposal.run === "")

export const reopeningsOf = (book: FrictionBook, held: ReadonlySet<string>, titleOf: TitleOf): RetrospectOpening[] =>
  book.proposals.filter((proposal) => isAwaitingRun(proposal) && !held.has(proposal.id)).map((proposal) => openingOf(book, proposal, titleOf))


export type StopOpening = { id: string; kind: typeof STOP_RETROSPECT; input: StopRetrospect }

const stopOpeningOf = (proposal: RetroProposal): StopOpening => ({ id: stopRequestOf(proposal.id), kind: STOP_RETROSPECT, input: { request: proposal.id } })

export const stopRetrospective = (book: FrictionBook, id: string): { book: FrictionBook; opening: StopOpening | null } => {
  const proposal = book.proposals.find((each) => each.id === id)
  if (proposal === undefined || (proposal.state !== "asked" && proposal.state !== "accepted")) return { book, opening: null }
  const stopping: RetroProposal = { ...proposal, state: "stopping" }
  return { book: withProposal(book, stopping), opening: stopping.run === "" ? null : stopOpeningOf(stopping) }
}

export const stopOpeningsOf = (book: FrictionBook, held: ReadonlySet<string>): StopOpening[] =>
  book.proposals.filter((proposal) => proposal.state === "stopping" && proposal.run !== "" && !held.has(stopRequestOf(proposal.id))).map(stopOpeningOf)

type Answered = { proposal: RetroProposal; line: string }
type Hearing = { title: string; newId: () => string }
type Answering = (proposal: RetroProposal, outcome: Outcome<unknown>, hearing: Hearing) => Answered
type AnswersByOutcome = { readonly [O in Exclude<Outcome<unknown>["state"], "pending">]: (proposal: RetroProposal, outcome: Extract<Outcome<unknown>, { state: O }>, hearing: Hearing) => Answered }

const BACK = "its friction is back in Needs you"

const backOf = (proposal: RetroProposal, hearing: Hearing): RetroProposal => ({ ...proposal, id: hearing.newId(), state: "proposed", reason: "", run: "" })

const NOTHING_STOPPED: StoppedRun = { run: "", withdrawn: [], allowed: [] }
const stoppedOf = (outcome: Extract<Outcome<unknown>, { state: "settled" }>): StoppedRun => decodeRetrospectStopped(outcome.result) ?? NOTHING_STOPPED

const STOP_ANSWERS: AnswersByOutcome = {
  settled: (proposal, outcome, hearing) => {
    const stopped = stoppedOf(outcome)
    return { proposal: backOf(proposal, hearing), line: `Retrospective on ${hearing.title}'s friction stopped · its run ${proposal.run} archived · ${countWord(stopped.withdrawn.length, "staged change")} withdrawn · ${countWord(stopped.allowed.length, "allowed change")} kept · ${BACK}` }
  },
  refused: (proposal, outcome, hearing) => ({ proposal: { ...proposal, state: "accepted" }, line: `The Retrospective did not stop its run on ${hearing.title}'s friction · ${outcome.refusal}` }),
}

export const heardStops = (book: FrictionBook, outcomes: ReadonlyMap<string, Outcome<unknown>>, titleOf: TitleOf, newId: () => string): { book: FrictionBook; heard: string[]; lines: string[] } => {
  const answered = book.proposals.flatMap((proposal) => {
    const outcome = outcomes.get(stopRequestOf(proposal.id))
    if (proposal.state !== "stopping" || outcome === undefined || outcome.state === "pending") return []
    const answer = (STOP_ANSWERS[outcome.state] as Answering)(proposal, outcome, { title: titleOf(proposal.station), newId })
    return [{ id: proposal.id, ...answer }]
  })
  return { book: afterAnswers(book, answered), heard: answered.map((each) => stopRequestOf(each.id)), lines: answered.map((each) => each.line) }
}

const afterAnswers = (book: FrictionBook, answered: readonly { id: string; proposal: RetroProposal }[]): FrictionBook => {
  const byId = new Map(answered.map((each) => [each.id, each.proposal]))
  return { ...book, proposals: book.proposals.map((proposal) => byId.get(proposal.id) ?? proposal) }
}

const runOf = (outcome: Extract<Outcome<unknown>, { state: "settled" }>): string => decodeRetrospectAccepted(outcome.result)?.run ?? ""

const ANSWERS: Readonly<Record<AwaitingRun["state"], AnswersByOutcome>> = {
  asked: {
    settled: (proposal, outcome, hearing) => ({ proposal: { ...proposal, state: "accepted", run: runOf(outcome) }, line: `Retrospective started on ${hearing.title}'s friction · ${runOf(outcome)}` }),
    refused: (proposal, outcome, hearing) => ({ proposal: { ...proposal, state: "refused", reason: outcome.refusal }, line: `Retrospective on ${hearing.title}'s friction refused · ${outcome.refusal}` }),
  },
  stopping: {
    settled: (proposal, outcome, hearing) => ({ proposal: { ...proposal, run: runOf(outcome) }, line: `Retrospective started on ${hearing.title}'s friction · ${runOf(outcome)}` }),
    refused: (proposal, outcome, hearing) => ({ proposal: backOf(proposal, hearing), line: `Retrospective on ${hearing.title}'s friction refused · ${outcome.refusal} · ${BACK}` }),
  },
}

const answeredOf = (proposal: AwaitingRun, outcome: Exclude<Outcome<unknown>, { state: "pending" }>, hearing: Hearing): Answered =>
  (ANSWERS[proposal.state][outcome.state] as Answering)(proposal, outcome, hearing)

export const heardRetrospects = (book: FrictionBook, outcomes: ReadonlyMap<string, Outcome<unknown>>, titleOf: TitleOf, newId: () => string): { book: FrictionBook; heard: string[]; lines: string[] } => {
  const answered = book.proposals.flatMap((proposal) => {
    const outcome = outcomes.get(proposal.id)
    if (!isAwaitingRun(proposal) || outcome === undefined || outcome.state === "pending") return []
    return [{ id: proposal.id, ...answeredOf(proposal, outcome, { title: titleOf(proposal.station), newId }) }]
  })
  return { book: afterAnswers(book, answered), heard: answered.map((each) => each.id), lines: answered.map((each) => each.line) }
}


export type FrictionRowInputs = {
  book: FrictionBook
  retrospects: Retrospects
  stationOf: (id: string) => DrawnNeedStation
  talkToDay: (compose: string) => Hop
  retrospectiveId: string
}

export const TAKE_RETROSPECTIVE: DrawnPress = { action: "takeRetrospective", label: "Take", icon: "check" }
const DROP = { label: "Drop", action: "dropRetrospective", danger: true } as const

const SEVERITY_WORD: Readonly<Record<PublishedFinding["severity"], string>> = { low: "Low", medium: "Medium", high: "High" }

type WaitingLook = { id: string; word: string; headline: string }
const WAITING_LOOKS: Readonly<Record<Waiting["state"], (proposal: Waiting) => WaitingLook>> = {
  proposed: (proposal) => ({ id: `retro-proposal:${proposal.id}`, word: "Friction", headline: `${countWord(proposal.records.length, "record")} · ${proposal.why}` }),
  refused: (proposal) => ({ id: `retro-refused:${proposal.id}:${stableIdOf(proposal.reason)}`, word: "Refused", headline: proposal.reason }),
}

const proposalRowOf = (inputs: FrictionRowInputs) => (proposal: Waiting): Raw => {
  const station = inputs.stationOf(proposal.station)
  const look = WAITING_LOOKS[proposal.state](proposal)
  return {
    ...look, station, title: `Run a retrospective on ${station.title}?`, at: proposal.at,
    isBlocked: false, target: proposal.id, lead: TAKE_RETROSPECTIVE, menu: [DROP],
    hop: hopOf(sessionHop("Talk to Day's assistant", proposal.by, `About your proposed retrospective on ${station.title} (${proposal.why}): `, ""), [], inputs.talkToDay("")),
    canDismiss: false, canSnooze: true, severity: "needs",
  }
}

const findingRowOf = (inputs: FrictionRowInputs, station: DrawnNeedStation, at: number) => (finding: PublishedFinding): Raw => ({
  id: `retro-finding:${finding.id}`, station, title: finding.what, word: "Finding", headline: `${SEVERITY_WORD[finding.severity]} · ${finding.subject}`, at,
  isBlocked: false, target: finding.id, lead: null, menu: [],
  hop: hopOf({ label: "Open in Retrospective", to: { kind: "desk", station: inputs.retrospectiveId, desk: finding.id }, compose: "" }, [], inputs.talkToDay(`About the retrospective's finding on ${station.title} "${finding.what}": `)),
  canDismiss: true, canSnooze: true, severity: "needs",
})

export const frictionRowsOf = (inputs: FrictionRowInputs): Raw[] => [
  ...inputs.book.proposals.filter(isWaiting).map(proposalRowOf(inputs)),
  ...inputs.retrospects.runs.filter((run) => run.state === "reported")
    .flatMap((run) => run.findings.map(findingRowOf(inputs, inputs.stationOf(run.station), inputs.retrospects.publishedAt))),
]

export const frictionProseOf = (book: FrictionBook): string[] => [
  ...book.records.map((record) => `${record.id} · ${record.station} · ${record.flow}${record.step === "" ? "" : ` · ${record.step}`} · ${record.what}`),
  ...book.proposals.map((proposal) => `${proposal.id} · retrospective on ${proposal.station} · ${proposal.state}${proposal.reason === "" ? "" : ` · ${proposal.reason}`}`),
]
