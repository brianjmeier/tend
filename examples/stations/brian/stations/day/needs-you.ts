// needs-you.ts — Needs you (the needs-you rulings and designs v2/v3, 2026-09-30): Day's one list of what needs Brian's attention or action, read from what Day already holds and what the stations it reads publish — Workers' feed, PRs' pull requests and lands, Backlog's items — never a second store. Each row is grouped under the station it comes from, by that station's name and icon; new rows lead a group, newest first, then rows where someone is blocked, then the rest oldest first; the group with the newest unseen row leads, else the one with the oldest blocked row. A row's id is stable across ticks, so seen, dismissed and snoozed stick (need-memory.ts). Nothing leaves because it was read: a row leaves by its own verb, by Dismiss where nobody is blocked, by Clear, or by Stands and Change in Catch up. Every row carries one hop (`DrawnHop`) to the agent whose words are on it — else the thing itself — and to every other agent involved, gone ones disabled with the reason, Talk to Day last with the row quoted; a hop pre-fills a composer and never sends, and what a worker is handed never mentions AFK or doubles. What he should only know — a spec conversation opened, a pull request merged, a spec written — is a `DrawnKnow`: a notice that fades and a Log line, never a row. What holds a thing on tonight's list back is a row too (the refusal audit), never a flat refusal. Imports block, land, log, need-memory, night, spec, stable-id, lib/text; types from the rest. No Tend import; nothing here reaches node.

import { titleOf, type Block } from "./block"
import type { DayWorkerFeed, DayWorkerLifecycleFact } from "./lib/day-worker-feed"
import type { PrFeed, PrSession } from "./lib/pr-items"
import type { Item, Items } from "./lib/published-items"
import { clip, countWord } from "./lib/text"
import { CLEAR_ITEM, LAND_PRESS, membersOf, type LandAsk } from "./land"
import type { State } from "./memory"
import { isDismissed, isSeen, isSnoozed } from "./need-memory"
import { askBySlotOf, heldLineOf, heldNightItemsOf, isNightOn, RUN_ANYWAY, workBySlotOf, type TonightDecision } from "./night"
import type { DrawnBlock, DrawnCatchUp, DrawnCatchUpRow, DrawnDayProposal, DrawnGoalProposal, DrawnHop, DrawnKnow, DrawnMenuItem, DrawnNeed, DrawnNeedGroup, DrawnNeedStation, DrawnNeedsYou, DrawnPress, DrawnProposal, DrawnTarget, DrawnWrapUp, Hop } from "./presentation"
import type { ReportDraft, ReportRun } from "./report"
import { isSpecced, type SpecAsk } from "./spec"
import { stableIdOf } from "./stable-id"
import { startOf, type WorkerStart } from "./start"
import type { UnblockAsk } from "./unblock"
import type { Instant, PlanningClock } from "./time"

const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
/* What he should only know stands as a notice for a day; the Log keeps it after. */
const KNOWN_FOR = DAY

/** The stations Day reads, each as its group wears it. */
export type NeedStations = { day: DrawnNeedStation; workers: DrawnNeedStation; prs: DrawnNeedStation; backlog: DrawnNeedStation }
/** Day's assistant while it waits on Brian in its chat: its session, its question, since when; none while it does not. */
export type AssistantAsking = { sessionId: string; question: string; at: Instant } | null
/** The reports Day holds, the runs that made them, and each report revision already sent to Backlog, as `reportId:revision`. */
export type ReportShelf = { drafts: readonly ReportDraft[]; runs: readonly ReportRun[]; sent: ReadonlySet<string> }

export type NeedInputs = {
  state: State
  clock: PlanningClock
  now: Instant
  stations: NeedStations
  /** Today's blocks and Later as the page draws them, and the proposals it draws: the presses a row leads with are theirs. */
  blocks: readonly DrawnBlock[]
  proposals: readonly DrawnProposal[]
  goalProposals: readonly DrawnGoalProposal[]
  dayProposals: readonly DrawnDayProposal[]
  wrapUp: DrawnWrapUp
  catchUp: DrawnCatchUp
  feed: DayWorkerFeed
  items: Items
  prs: PrFeed
  reports: ReportShelf
  assistant: AssistantAsking
  /** The sessions Day holds that stand now — its doubles and checkers — by id. */
  standing: ReadonlySet<string>
  /** What on tonight's list waits on Brian's decision (the refusal audit), and the repositories Workers manages, to attach one in place. */
  tonight: readonly TonightDecision[]
  repositories: readonly string[]
  /** Proposals whose suggested ticket a double folded or found not needed (2026-10-01): off this list, still in Catch up. */
  setAside?: ReadonlySet<string>
}

/** A row before Day's memory reads it: everything but whether it is new. */
type Raw = Omit<DrawnNeed, "isNew" | "age">

const isWritten = (words: string): boolean => words !== ""

const capitalised = (words: string): string => (words === "" ? words : `${words[0]!.toUpperCase()}${words.slice(1)}`)

const ageOf = (elapsed: number): string => {
  if (elapsed < HOUR) return `${Math.floor(elapsed / MINUTE)}m`
  if (elapsed < DAY) return `${Math.floor(elapsed / HOUR)}h`
  return `${Math.floor(elapsed / DAY)}d`
}

const TALK_TO_DAY = "Talk to Day"

/** Talk to Day, with the row quoted: it is on every row's ⋯, last. */
export const talkToDayOf = (compose: string): Hop => ({ label: TALK_TO_DAY, to: { kind: "day" }, compose })

const quoteOf = (station: DrawnNeedStation, title: string, word: string, headline: string): string =>
  `About "${title}" on ${station.title} (${[word, headline].filter(isWritten).join(" · ")}): `

const NO_SESSION_YET = "It has no session yet."

/** A hop into a session; with none yet, or one that is gone, disabled saying why. */
const sessionHop = (label: string, sessionId: string | null, compose: string, gone: string): Hop => {
  if (sessionId === null) return { label, to: { kind: "session", sessionId: "" }, compose, reason: NO_SESSION_YET }
  if (gone !== "") return { label, to: { kind: "session", sessionId }, compose, reason: gone }
  return { label, to: { kind: "session", sessionId }, compose }
}

const pageHop = (label: string, target: DrawnTarget): Hop => ({ label, to: { kind: "page", target }, compose: "" })

/** Another station's own page (stage.openStation). */
const stationHop = (label: string, station: DrawnNeedStation): Hop => ({ label, to: { kind: "station", stationId: station.id }, compose: "" })

/** v3 §3: ↗ is `lead`, the ⋯ lists the others and Talk to Day last — once. */
const hopOf = (lead: Hop, others: readonly Hop[], day: Hop): DrawnHop => ({ lead, others: lead.to.kind === "day" ? others : [...others, day] })

const allFacts = (facts: readonly DayWorkerLifecycleFact[]): DayWorkerLifecycleFact[] => facts.flatMap((fact) => [fact, ...allFacts(fact.children)])

const factsOf = (feed: DayWorkerFeed): DayWorkerLifecycleFact[] => (feed.status === "missing" ? [] : allFacts(feed.workers))

const GONE_LIFECYCLES: readonly DayWorkerLifecycleFact["lifecycle"][] = ["retired", "failed"]

/** Why the worker in a session cannot be opened now: retired, or gone from Workers' feed; "" while it stands. */
const workerGoneOf = (facts: readonly DayWorkerLifecycleFact[], sessionId: string): string => {
  const fact = facts.find((each) => each.sessionId === sessionId)
  if (fact === undefined) return "The worker is no longer in Workers' feed."
  return GONE_LIFECYCLES.includes(fact.lifecycle) ? `The worker ${fact.lifecycle}.` : ""
}

const standingGone = (standing: ReadonlySet<string>, id: string | undefined, who: string): string => {
  if (id === undefined) return `There is no ${who}.`
  return standing.has(id) ? "" : `The ${who} is archived.`
}

const DID_WORDS: Readonly<Record<DrawnCatchUpRow["state"], string>> = { answered: "answered", held: "held", declined: "declined", waiting: "waited on", provisional: "decided provisionally on", folded: "folded", "not needed": "set aside as not needed" }

/** Talk to the double: opening it after Back re-grants it for this one claim, so it can undo its own decision (needs-you rulings). */
const doubleHopOf = (row: DrawnCatchUpRow, standing: ReadonlySet<string>): Hop => {
  const compose = row.state === "waiting" ? `About "${row.question}": ${row.reason} ` : `You ${DID_WORDS[row.state]} "${row.question}" because ${row.reason}. `
  const hop = sessionHop("Talk to the double", row.doubleId ?? null, compose, standingGone(standing, row.doubleId, "double"))
  return hop.reason === undefined ? { ...hop, to: { kind: "double", sessionId: row.doubleId!, claimId: row.id } } : hop
}

/** The double and the checker on a question, each a hop — gone ones disabled saying why; nothing about them reaches the worker. */
const doubleHopsOf = (row: DrawnCatchUpRow | undefined, standing: ReadonlySet<string>): Hop[] => {
  if (row === undefined) return []
  const double = doubleHopOf(row, standing)
  const checker = row.checkerId === undefined ? [] : [sessionHop("Talk to the checker", row.checkerId, `About "${row.question}": `, standingGone(standing, row.checkerId, "checker"))]
  return [double, ...checker]
}

/* ---------- Workers ---------- */

const isNeeding = (fact: DayWorkerLifecycleFact): boolean => fact.ownNeeds && !GONE_LIFECYCLES.includes(fact.lifecycle)

const atOf = (iso: string | null | undefined, otherwise: Instant): Instant => {
  const at = iso === null || iso === undefined ? Number.NaN : Date.parse(iso)
  return Number.isFinite(at) ? at : otherwise
}

const workerRowOf = (inputs: NeedInputs, facts: readonly DayWorkerLifecycleFact[], waiting: ReadonlyMap<string, DrawnCatchUpRow>) => (fact: DayWorkerLifecycleFact): Raw => {
  const station = inputs.stations.workers
  const isReturned = fact.lifecycle === "returned"
  const held = fact.sessionId === null ? undefined : waiting.get(fact.sessionId)
  const word = capitalised(fact.word)
  const headline = [fact.hand, ...(held === undefined ? [] : [`${capitalised(held.state)}: ${held.question}`])].filter(isWritten).join(" · ")
  const lead = sessionHop("Talk to the worker", fact.sessionId, isReturned ? `About your return: ${fact.hand}` : "", fact.sessionId === null ? "" : workerGoneOf(facts, fact.sessionId))
  return {
    id: `worker:${fact.slot}:${fact.at ?? ""}`, station, title: fact.title, word, headline, at: atOf(fact.at, inputs.now),
    isBlocked: !isReturned, target: "", lead: null, menu: [],
    hop: hopOf(lead, doubleHopsOf(held, inputs.standing), talkToDayOf(quoteOf(station, fact.title, word, headline))),
    canDismiss: isReturned, canSnooze: isReturned, severity: "needs", ...(isQuietAtNight(inputs, held) ? { isQuiet: true } : {}),
  }
}

const CATCH_UP_WORDS: Readonly<Record<DrawnCatchUpRow["state"], string>> = { answered: "Answered", held: "Held", declined: "Declined", waiting: "Waiting", provisional: "Provisional", folded: "Folded", "not needed": "Not needed" }

/** A question nothing answered while he was away — the gate refused the call, nothing was sent, or the double reported an answer the daemon never ran — waits on Brian, blocked: Talk to the worker — ↗ opens it —; the double and the checker in ⋯. A held or declined question stands on its worker's own row while the worker waits (v2 #27). */
const doubleRowOf = (inputs: NeedInputs, facts: readonly DayWorkerLifecycleFact[]) => (row: DrawnCatchUpRow): Raw => {
  const station = inputs.stations.workers
  const word = CATCH_UP_WORDS[row.state]
  const headline = [row.question, row.reason].filter(isWritten).join(" · ")
  return {
    id: `double:${row.id}`, station, title: row.workerTitle, word, headline, at: inputs.now - ageMsOf(row.ageLabel),
    target: "", lead: null, menu: [],
    isBlocked: true,
    hop: hopOf(sessionHop("Talk to the worker", row.workerId, "", workerGoneOf(facts, row.workerId)), doubleHopsOf(row, inputs.standing), talkToDayOf(quoteOf(station, row.workerTitle, word, headline))),
    canDismiss: false, canSnooze: false, severity: "needs", ...(isQuietAtNight(inputs, row) ? { isQuiet: true } : {}),
  }
}

/** Change (plan v35, v3 §2a): the worker opens with the question and the answer it got quoted, and the undo — attributed to nobody, nothing about who answered. */
export const changeComposeOf = (row: Pick<DrawnCatchUpRow, "question" | "answer" | "undo">): string =>
  [`On "${row.question}" the answer was "${row.answer}".`, ...(row.undo === "" ? [] : [`To undo it: ${row.undo}.`]), "Instead: "].join(" ")

/** Change on a filed ticket takes it back through Backlog, then opens the worker told so — nothing sent, nothing said of who filed it —, or, the worker gone, stays on the row; with no key yet there is nothing to take back. */
const ticketChangeOf = (row: DrawnCatchUpRow, ticket: NonNullable<DrawnCatchUpRow["ticket"]>, facts: readonly DayWorkerLifecycleFact[]): Hop => {
  if (row.undo === "") return { label: "Change", to: { kind: "session", sessionId: row.workerId }, compose: "", reason: ticket.key === "" ? "Backlog has not filed it yet." : "It is already being taken back." }
  if (workerGoneOf(facts, row.workerId) !== "") return pageHop("Change", { kind: "catchUp", id: row.id })
  return sessionHop("Change", row.workerId, `The ticket you suggested, "${ticket.title}", was filed as ${ticket.key} and is now withdrawn. `, "")
}

/** Every answered row of Catch up with its hops: ↗ is Change, the worker; the double and the checker, then Talk to Day, in ⋯. */
export const withCatchUpHops = (catchUp: DrawnCatchUp, feed: DayWorkerFeed, standing: ReadonlySet<string>): DrawnCatchUp => {
  const facts = factsOf(feed)
  const hopsOf = (row: DrawnCatchUpRow): DrawnCatchUpRow => {
    const change = row.ticket === undefined ? sessionHop("Change", row.workerId, changeComposeOf(row), workerGoneOf(facts, row.workerId)) : ticketChangeOf(row, row.ticket, facts)
    const day = talkToDayOf(`About what was answered for me on "${row.question}" (${row.workerTitle}): "${row.answer}" because ${row.reason}. `)
    return { ...row, change, hop: hopOf(change, doubleHopsOf(row, standing), day) }
  }
  return { ...catchUp, answered: catchUp.answered.map(hopsOf) }
}

/** Catch up prints an age, `12m` or `1h 5m`; the row's instant is read back from it. */
const ageMsOf = (label: string): number => {
  const hours = /(\d+)h/.exec(label)
  const minutes = /(\d+)m/.exec(label)
  return (hours === null ? 0 : Number(hours[1]) * HOUR) + (minutes === null ? 0 : Number(minutes[1]) * MINUTE)
}

const EDIT_TO_FOCUS = (id: string) => (item: DrawnMenuItem): DrawnMenuItem => (item.action === "editProposal" ? { ...item, opens: { kind: "proposal", id } } : item)

/** A north or a ticket a worker proposed: its own ✓ and ⋯, the proposing worker on the hop. */
const northRowOf = (inputs: NeedInputs, facts: readonly DayWorkerLifecycleFact[]) => (drawn: DrawnProposal): Raw => {
  const station = inputs.stations.workers
  const proposal = inputs.state.proposals.find((each) => each.id === drawn.id)
  const word = drawn.kind === "ticket" ? "Ticket suggested" : "North proposed"
  const by = proposal?.proposedBy ?? ""
  const lead = sessionHop("Talk to the worker", by === "" ? null : by, `You proposed: "${drawn.line}". `, by === "" ? "" : workerGoneOf(facts, by))
  return {
    id: `north:${drawn.id}`, station, title: drawn.line, word, headline: drawn.facts, at: proposal?.at ?? inputs.now,
    isBlocked: false, target: drawn.id, lead: drawn.press, menu: drawn.menu.map(EDIT_TO_FOCUS(drawn.id)), opens: { kind: "proposal", id: drawn.id },
    hop: hopOf(lead, [], talkToDayOf(quoteOf(station, drawn.line, word, drawn.facts))),
    canDismiss: false, canSnooze: true, severity: "needs",
  }
}

const CREATE_TICKET: DrawnPress = { action: "fileGoalTicket", label: "Create ticket", icon: "plus" }
const DISMISS_GOAL: DrawnMenuItem = { label: "Dismiss", action: "dismissGoalProposal", danger: true }
const createTicketOf = (isFiling: boolean): DrawnPress => (isFiling ? { ...CREATE_TICKET, reason: "The ticket is being filed." } : CREATE_TICKET)

const goalProposalRowOf = (inputs: NeedInputs, facts: readonly DayWorkerLifecycleFact[]) => (drawn: DrawnGoalProposal): Raw => {
  const station = inputs.stations.workers
  const proposal = inputs.state.goalProposals.find((each) => each.id === drawn.id)
  const isPending = drawn.status === "pending"
  const title = isPending ? drawn.line : drawn.ticket.title
  const word = isPending ? "Goal suggested" : "Ticket suggested"
  const isFiling = !isPending && drawn.ticket.word === "filing…"
  const worker = proposal?.source.worker ?? ""
  const lead = sessionHop("Talk to the worker", worker === "" ? null : worker, `You suggested: "${title}". `, worker === "" ? "" : workerGoneOf(facts, worker))
  return {
    id: `goal-proposal:${drawn.id}`, station, title, word, headline: `From ${drawn.sourceBlock}`, at: proposal?.at ?? inputs.now,
    isBlocked: false, target: drawn.id, lead: isPending ? null : createTicketOf(isFiling),
    menu: [isFiling ? { ...DISMISS_GOAL, reason: "Wait for Backlog's answer before dismissing." } : DISMISS_GOAL], opens: { kind: "goalProposal", id: drawn.id },
    hop: hopOf(lead, [], talkToDayOf(quoteOf(station, title, word, `From ${drawn.sourceBlock}`))),
    canDismiss: false, canSnooze: true, severity: "needs",
  }
}

/** Workers keeps the tidy rows Day proposed for Brian to confirm on its page; Day points at them once. */
const tidyRowsOf = (inputs: NeedInputs, facts: readonly DayWorkerLifecycleFact[]): Raw[] => {
  const pending = facts.flatMap((fact) => (fact.tidy ?? []).filter((tidy) => tidy.state === "pending"))
  if (pending.length === 0) return []
  const station = inputs.stations.workers
  const rows = countWord(pending.length, "tidy row")
  const title = `Workers holds ${rows}`
  const word = [...new Set(pending.map((tidy) => tidy.kind))].join(" · ")
  return [{
    id: `tidy:${stableIdOf(pending.map((tidy) => tidy.id).sort().join(" "))}`, station, title, word, headline: "Confirm or dismiss each on Workers' page", at: inputs.now,
    isBlocked: false, target: "", lead: null, menu: [],
    hop: hopOf(stationHop("Open Workers", station), [], talkToDayOf(`You proposed ${rows} Workers holds for me (${word}). `)),
    canDismiss: false, canSnooze: true, severity: "needs",
  }]
}

/* ---------- Day ---------- */

/** The refusal audit: a proposal Take would refuse hops to the assistant with the reason quoted, so it can propose it again. */
const staleWordsOf = (press: DrawnPress): string => (press.reason === undefined ? "" : `Take refuses it — ${press.reason} `)

const dayProposalRowOf = (inputs: NeedInputs) => (drawn: DrawnDayProposal): Raw => {
  const station = inputs.stations.day
  const word = `${drawn.word} proposed`
  const headline = [drawn.spanLabel, drawn.headline].filter(isWritten).join(" · ")
  const proposal = inputs.state.assistantProposals.find((each) => each.id === drawn.id)
  return {
    id: `proposal:${drawn.id}`, station, title: drawn.title, word, headline, at: drawn.at ?? inputs.now,
    isBlocked: false, target: drawn.id, lead: drawn.press, menu: drawn.menu,
    hop: hopOf(talkToDayOf(`About your proposal "${drawn.title}" (${proposal?.reason ?? drawn.headline}): ${staleWordsOf(drawn.press)}`), [], talkToDayOf("")),
    canDismiss: false, canSnooze: true, severity: "needs",
  }
}

const RETRY: DrawnPress = { action: "start", label: "Retry", icon: "bolt" }

type StartTrouble = { word: string; why: string }
const START_TROUBLES: { readonly [K in WorkerStart["state"]]?: (start: Extract<WorkerStart, { state: K }>) => StartTrouble } = {
  failed: (start) => ({ word: "Start failed", why: start.why }),
  refused: (start) => ({ word: "Workers refused", why: start.refusal }),
}

/** A start that went wrong; the absent start reads as a refusal with no words, and is none. */
const troubleOf = (start: WorkerStart): StartTrouble | null => {
  const read = START_TROUBLES[start.state] as ((start: WorkerStart) => StartTrouble) | undefined
  if (read === undefined || start.requestId === "") return null
  return read(start)
}

/** A start Workers could not make for one of today's blocks: Retry leads; no agent was there — code refused —, so ↗ is the block. */
const startRowsOf = (inputs: NeedInputs): Raw[] => inputs.blocks.flatMap((drawn) => {
  const start = startOf(inputs.state.starts, drawn.id)
  const trouble = troubleOf(start)
  if (trouble === null) return []
  const station = inputs.stations.day
  return [{
    id: `start:${drawn.id}:${start.at}`, station, title: drawn.title, word: trouble.word, headline: trouble.why, at: start.at,
    isBlocked: false, target: drawn.id, lead: drawn.press?.action === "start" ? drawn.press : RETRY, menu: [], opens: { kind: "block", id: drawn.id },
    hop: hopOf(pageHop("Show the block", { kind: "block", id: drawn.id }), [], talkToDayOf(`Start of "${drawn.title}" failed: ${trouble.why}. What should change? `)),
    canDismiss: true, canSnooze: true, severity: "needs",
  }]
})

const blockOf = (state: State, id: string): Block | undefined => state.blocks.find((block) => block.id === id)

const prsDeskHop = (context: string, number: number): Hop => ({ label: "Open in PRs", to: { kind: "desk", context, desk: String(number) }, compose: "" })

/** PRs' refusal is its merge gate and stands (the refusal audit): the row keeps Land to press again, PRs' page at the pull request and Talk to Day a hop away. */
const landRefusedRowsOf = (inputs: NeedInputs): Raw[] => inputs.state.lands.filter((ask) => ask.state === "refused").flatMap((ask) => {
  const block = blockOf(inputs.state, ask.block)
  if (block === undefined) return []
  const station = inputs.stations.day
  const title = titleOf(block.name)
  const prs = block.pr === undefined ? [] : [prsDeskHop(inputs.stations.prs.id, block.pr.number)]
  return [{
    id: `land-refused:${ask.id}:${ask.at}`, station, title, word: "PRs refused", headline: ask.reason, at: ask.at,
    isBlocked: false, target: block.id, lead: LAND_PRESS, menu: [], opens: { kind: "block", id: block.id },
    hop: hopOf(pageHop("Show the block", { kind: "block", id: block.id }), prs, talkToDayOf(`PRs refused to land "${title}": ${ask.reason}. `)),
    canDismiss: true, canSnooze: true, severity: "needs",
  }]
})

const APPLY: DrawnPress = { action: "applyReport", label: "Apply", icon: "check" }

const reportRowsOf = (inputs: NeedInputs): Raw[] => inputs.reports.drafts.filter((draft) => draft.changes.length > 0 && !inputs.reports.sent.has(`${draft.id}:${draft.revision}`)).map((draft) => {
  const station = inputs.stations.day
  const title = `Report · ${inputs.clock.dateOf(inputs.clock.boundsOf(draft.day).start)}`
  const word = countWord(draft.changes.length, "ticket change")
  const changes = draft.changes.map((change) => `${change.kind} ${change.itemId}: ${change.reason}`).join("; ")
  return {
    id: `report:${draft.id}:${draft.revision}`, station, title, word, headline: "Apply to Backlog", at: draft.updatedAt,
    isBlocked: false, target: draft.id, lead: APPLY, input: { expectedRevision: draft.revision },
    menu: [{ label: "Open report", action: "showReport", opens: { kind: "report", id: draft.id } }], opens: { kind: "report", id: draft.id },
    hop: hopOf(talkToDayOf(`About report ${draft.id} (${draft.day}), its proposed changes: ${changes}. `), [pageHop("Open the report", { kind: "report", id: draft.id }), { label: "Open the sweep", to: { kind: "page", target: { kind: "report", id: draft.id } }, compose: "", reason: "The sweep is a job, not a conversation." }], talkToDayOf("")),
    canDismiss: true, canSnooze: true, severity: "needs",
  }
})

const WRAP_UP_NOW: DrawnPress = { action: "wrapUp", label: "Wrap up now", icon: "sunset" }
const KEEP_TODAY_OPEN: DrawnMenuItem = { label: "Keep today open", action: "skipTonight" }

/** Wrap up's hour passed while Day was away and it has not run (v2 #25). */
const lateWrapUpRowsOf = (inputs: NeedInputs): Raw[] => {
  const band = inputs.wrapUp
  if (inputs.now <= band.span.start + HOUR || band.state === "settled" || band.press.reason !== undefined) return []
  const station = inputs.stations.day
  const headline = "The hour passed while Day was away; unfinished blocks are still here"
  return [{
    id: `wrap-up:${inputs.clock.dayOf(inputs.now)}`, station, title: "Wrap up", word: "Did not run", headline, at: band.span.start,
    isBlocked: false, target: "", lead: WRAP_UP_NOW, menu: [KEEP_TODAY_OPEN],
    hop: hopOf(talkToDayOf(`Wrap up did not run at ${band.timeLabel}. `), [], talkToDayOf("")),
    canDismiss: false, canSnooze: true, severity: "needs",
  }]
}

/** The assistant waits on Brian in its chat: its question is his to answer (v2 §4 — no double answers it). */
const assistantRowsOf = (inputs: NeedInputs): Raw[] => {
  const asking = inputs.assistant
  if (asking === null) return []
  const station = inputs.stations.day
  return [{
    id: `assistant-asks:${asking.sessionId}:${stableIdOf(asking.question)}`, station, title: "Day", word: "Asks", headline: asking.question, at: asking.at,
    isBlocked: true, target: "", lead: null, menu: [],
    hop: { lead: { label: TALK_TO_DAY, to: { kind: "session", sessionId: asking.sessionId }, compose: "" }, others: [] },
    canDismiss: false, canSnooze: false, severity: "needs",
  }]
}

/** One row per AFK window whose answers wait on Stands or Change: it opens the Catch up list there, and leaves once every answer of it is reviewed. */
const catchUpRowsOf = (inputs: NeedInputs): Raw[] => (inputs.catchUp.windows ?? []).flatMap((window) => {
  const answered = inputs.catchUp.answered.filter((row) => row.window === window.id)
  if (answered.length === 0) return []
  const station = inputs.stations.day
  const title = `Catch up · ${window.spanLabel}`
  const word = `${answered.length} answered for you`
  return [{
    id: `catch-up:${window.id}`, station, title, word, headline: "Stands or Change each", at: window.from,
    isBlocked: false, target: "", lead: null, menu: [], opens: { kind: "catchUp", id: window.id },
    hop: hopOf(pageHop("Open Catch up", { kind: "catchUp", id: window.id }), [], talkToDayOf(`About the AFK window ${window.spanLabel}: ${answered.length} answered for me — ${answered.map((row) => `${row.workerTitle}: "${row.question}" → "${row.answer}"`).join("; ")}. `)),
    canDismiss: false, canSnooze: true, severity: "needs",
  }]
})

/** One row per night once it ended: it opens the morning report's last night where there is one, and stays until Dismiss. */
const lastNightRowsOf = (inputs: NeedInputs): Raw[] => {
  const window = inputs.state.night.window
  if (window === undefined || window.endedAt === undefined) return []
  const { clock } = inputs
  const station = inputs.stations.day
  const started = inputs.state.night.started.filter((start) => start.epoch === window.epoch && start.refusal === "")
  const run = inputs.reports.runs.find((each) => each.trigger === "morning" && each.day === clock.dayOf(window.endedAt!))
  const draft = run === undefined ? undefined : inputs.reports.drafts.find((each) => each.id === run.draftId)
  const span = `${clock.timeOf(window.from)}–${clock.timeOf(window.endedAt)}`
  const lines = draft?.lastNight ?? started.map((start) => start.title)
  const held = heldNightItemsOf(inputs.state, inputs.now, workBySlotOf(inputs.feed), askBySlotOf(inputs.feed)).map(heldLineOf)
  const headline = held.length === 0 ? `Ended on ${window.endedBy ?? "the set hour"}` : held.join(" · ")
  const lead = draft === undefined
    ? { label: "Open last night", to: { kind: "page" as const, target: { kind: "lastNight" as const, id: "" } }, compose: "", reason: "No morning report reads this night yet." }
    : pageHop("Open last night", { kind: "lastNight", id: draft.id })
  return [{
    id: `${LAST_NIGHT}${window.id}`, station, title: `Last night · ${span}`, word: `${started.length} started`, headline, at: window.endedAt,
    isBlocked: false, target: "", lead: null, menu: [], ...(draft === undefined ? {} : { opens: { kind: "lastNight" as const, id: draft.id } }),
    hop: hopOf(lead, [], talkToDayOf(`Last night (${span}): ${lines.join("; ")}. `)),
    canDismiss: true, canSnooze: true, severity: "needs",
  }]
}

/* ---------- Tonight (the refusal audit) ---------- */

/** Where a listed thing stands on the page, when it does: the hop to it and what the row opens. */
type Place = { hops: Hop[]; opens?: DrawnTarget }
const NOWHERE: Place = { hops: [] }
const PLACES: { readonly [K in TonightDecision["ref"]["kind"]]: (id: string) => Place } = {
  block: (id) => ({ hops: [pageHop("Show the block", { kind: "block", id })], opens: { kind: "block", id } }),
  later: (id) => ({ hops: [pageHop("Show the row in Later", { kind: "later", id })], opens: { kind: "later", id } }),
  ticket: () => NOWHERE,
  project: () => NOWHERE,
}

const withoutStop = (reason: string): string => reason.replace(/\.$/, "")

const DECISION_WORDS: { readonly [K in TonightDecision["hold"]]: (decision: TonightDecision) => { word: string; compose: string } } = {
  blocked: (decision) => ({
    word: withoutStop(decision.reason),
    compose: `"${decision.title}" is on tonight's list, but Backlog publishes it ${withoutStop(decision.reason).replace(/^Blocked/, "blocked")}. Help me decide: remove or relate the blocker in Backlog, split off what can run now, take it off tonight, or run it tonight anyway. `,
  }),
  repository: (decision) => ({
    word: "Needs a repository",
    compose: `"${decision.title}" is on tonight's list, but Night has no repository to run it in. Help me decide which repository it runs in, or take it off tonight. `,
  }),
}

const REMOVE_TONIGHT: DrawnMenuItem = { label: "Remove from Tonight", action: "untonight" }

const REMOVE_BLOCKER = "Remove the blocker"

/** Remove the blocker (the refusal audit): Backlog asked to take away one of the blockers it publishes, each a choice — none it was already asked about; with none left, disabled saying so. */
const removeBlockerOf = (blocking: NonNullable<TonightDecision["blocking"]>, unblocks: readonly UnblockAsk[]): DrawnMenuItem[] => {
  const asked = new Set(unblocks.filter((ask) => ask.key === blocking.key && ask.state !== "refused").map((ask) => ask.blockedBy))
  const left = blocking.blockedBy.filter((key) => !asked.has(key))
  const item = { label: REMOVE_BLOCKER, action: "removeBlocker", subject: blocking.key }
  if (left.length === 0) return [{ ...item, reason: `Backlog was asked to remove ${blocking.blockedBy.join(", ")}; it answers on its next pass.` }]
  return [{ ...item, choice: { field: "blockedBy", options: left.map((key) => ({ value: key, label: key })) } }]
}

/** The fix Brian may make in place: run it anyway over its blockers, or ask Backlog to remove one; attach a repository to its block or row of Later, when Workers manages one. */
const fixesOf = (decision: TonightDecision, place: Place, inputs: NeedInputs): DrawnMenuItem[] => {
  if (decision.hold === "blocked") return [RUN_ANYWAY, ...(decision.blocking === undefined ? [] : removeBlockerOf(decision.blocking, inputs.state.unblocks))]
  const { repositories } = inputs
  if (place.opens === undefined || repositories.length === 0) return []
  return [{ label: "Attach a repository", action: "attach", subject: decision.ref.id, choice: { field: "repository", options: repositories.map((name) => ({ value: name, label: name })) } }]
}

/** Blocked Tonight (the needs-you rulings, the refusal audit): what holds a listed thing back is brought to Brian, not refused — Night waits on him, so it neither dismisses nor snoozes; ↗ is Day's assistant with the refusal and the options quoted, the block or row in ⋯; he decides there, or runs it anyway, attaches a repository or takes it off right on the row. */
/** Ruling 15 (2026-10-01): what Backlog publishes blocking a thing sits in Backlog's group — it is the source of truth; what only Day knows — no repository — in Day's. */
const TONIGHT_STATIONS: Readonly<Record<TonightDecision["hold"], (stations: NeedStations) => DrawnNeedStation>> = {
  blocked: (stations) => stations.backlog,
  repository: (stations) => stations.day,
}

const tonightRowsOf = (inputs: NeedInputs): Raw[] => inputs.tonight.map((decision) => {
  const station = TONIGHT_STATIONS[decision.hold](inputs.stations)
  const words = DECISION_WORDS[decision.hold](decision)
  const place = PLACES[decision.ref.kind](decision.ref.id)
  return {
    id: `tonight:${decision.key}:${stableIdOf(decision.reason)}`, station, title: decision.title, word: words.word, headline: "decide", at: decision.at,
    isBlocked: true, target: decision.key, lead: null, menu: [...fixesOf(decision, place, inputs), REMOVE_TONIGHT],
    ...(place.opens === undefined ? {} : { opens: place.opens }),
    hop: hopOf(talkToDayOf(words.compose), place.hops, talkToDayOf("")),
    canDismiss: false, canSnooze: false, severity: "needs",
  }
})

/** A blocker Backlog would not remove, or would not put back on Brian's undo: its words, Talk to Day — nobody waits on it, so it dismisses. */
const UNBLOCK_TROUBLES: { readonly [K in UnblockAsk["state"]]?: string } = { refused: "Not removed", reblocking: "Not put back" }

const unblockRowsOf = (inputs: NeedInputs): Raw[] => inputs.state.unblocks.flatMap((ask) => {
  const word = UNBLOCK_TROUBLES[ask.state]
  if (word === undefined || ask.reason === "") return []
  const station = inputs.stations.backlog
  const title = `${ask.blockedBy} blocking ${ask.key}`
  const verb = ask.state === "refused" ? "remove" : "put back"
  return [{
    id: `unblock-${ask.state}:${ask.id}:${stableIdOf(ask.reason)}`, station, title, word, headline: ask.reason, at: ask.at,
    isBlocked: false, target: "", lead: null, menu: [],
    hop: hopOf(talkToDayOf(`Backlog did not ${verb} ${title}: ${ask.reason} `), [], talkToDayOf("")),
    canDismiss: true, canSnooze: true, severity: "needs",
  }]
})

/* ---------- PRs ---------- */

const laneHopOf = (number: number) => (session: PrSession): Hop =>
  sessionHop(`Talk to the ${session.lane} worker on #${number}`, session.sessionId, "", session.isAlive ? "" : `The ${session.lane} worker on #${number} is gone.`)

/** The pull requests Day cares about, by repository and number: each Land block's, and each pull request a worker in its feed finished with. */
const caredPrsOf = (inputs: NeedInputs): Set<string> => new Set([
  ...inputs.state.blocks.flatMap((block) => (block.pr === undefined ? [] : [`${block.pr.repository}#${block.pr.number}`])),
  ...factsOf(inputs.feed).flatMap((fact) => (fact.done === undefined || fact.done.pr === null ? [] : [`${inputs.prs.repository}#${fact.done.pr}`])),
])

/** 2026-10-01: a pull request Day cares about that was closed without merging is a row in PRs' group: ↗ its lane worker when PRs holds one, else PRs' page. */
const closedPrRowsOf = (inputs: NeedInputs): Raw[] => {
  const cared = caredPrsOf(inputs)
  const station = inputs.stations.prs
  return inputs.prs.items.filter((item) => item.isClosed === true && cared.has(`${item.repository}#${item.number}`)).map((item) => {
    const lanes = (item.sessions ?? []).map(laneHopOf(item.number))
    const lead = lanes.find((hop) => hop.reason === undefined) ?? stationHop("Open Pull Requests", station)
    const title = `#${item.number} · ${item.title}`
    return {
      id: `pr-closed:${item.repository}#${item.number}`, station, title, word: "Closed", headline: "Closed without merging", at: item.updatedAt,
      isBlocked: false, target: "", lead: null, menu: [],
      hop: hopOf(lead, lanes.filter((hop) => hop !== lead), talkToDayOf(`#${item.number} "${item.title}" was closed without merging. `)),
      canDismiss: true, canSnooze: true, severity: "needs",
    }
  })
}

const LAND_ENDS: readonly string[] = ["Landed", "Held"]
const CLEAR_PRESS: DrawnPress = { action: "clearLand", label: "Clear", icon: "check" }
const CLEARING = "Clearing is asked; PRs answers on its next pass."

/** Ruling 3 and the needs-you rulings: a land that ended Landed or Held stays a row until Brian clears it; Landed only wants knowing, so its notice fades. ↗ is the held-reply worker PRs set on it, else PRs' page at the pull request. */
const landRowsOf = (inputs: NeedInputs): Raw[] => inputs.state.lands.flatMap((ask: LandAsk) => {
  const block = blockOf(inputs.state, ask.block)
  if (ask.end === null || !LAND_ENDS.includes(ask.end.state) || block?.pr === undefined) return []
  const station = inputs.stations.prs
  const pr = block.pr
  const title = titleOf(block.name)
  const isHeld = ask.end.state === "Held"
  const sessions = membersOf(pr, inputs.prs).flatMap((item) => (item.sessions ?? []).map(laneHopOf(item.number)))
  const heldReply = sessions.find((hop) => hop.label.startsWith("Talk to the held-reply") && hop.reason === undefined)
  const desk = prsDeskHop(station.id, pr.number)
  const lead = isHeld && heldReply !== undefined ? heldReply : desk
  const isClearing = ask.state === "clearing"
  const clear = isClearing ? { ...CLEAR_PRESS, reason: CLEARING } : CLEAR_PRESS
  const clearItem = isClearing ? { ...CLEAR_ITEM, reason: CLEARING } : CLEAR_ITEM
  return [{
    id: `land:${ask.block}:${ask.end.at}`, station, title, word: ask.end.state, headline: ask.end.reason, at: ask.end.at,
    isBlocked: false, target: block.id, lead: isHeld ? null : clear, menu: isHeld ? [clearItem] : [], opens: { kind: "block", id: block.id },
    hop: hopOf(lead, [...(lead === desk ? [] : [desk]), ...sessions.filter((hop) => hop !== lead)], talkToDayOf(`Land "${title}" ${isHeld ? `stopped: ${ask.end.reason}` : "landed"}. `)),
    canDismiss: false, canSnooze: true, severity: isHeld ? "needs" : "info",
  }]
})

/* ---------- Backlog ---------- */

const SPEC_AGAIN: DrawnPress = { action: "specWithBacklog", label: "Spec again", icon: "refresh" }

const isIdeaRow = (state: State, id: string): boolean => state.later.some((row) => row.id === id && row.name.kind === "text" && row.purpose !== "afk")

const specRefusedRowsOf = (inputs: NeedInputs): Raw[] => inputs.state.specs.filter((spec) => spec.state === "refused" || (spec.state === "withdrawing" && spec.reason !== "")).map((spec: SpecAsk) => {
  const station = inputs.stations.backlog
  const isWithdraw = spec.state === "withdrawing"
  const word = isWithdraw ? "Not withdrawn" : "Refused"
  const canAgain = !isWithdraw && spec.later !== "" && isIdeaRow(inputs.state, spec.later)
  const target: DrawnTarget = { kind: "later", id: spec.later }
  const day = talkToDayOf(`Backlog ${isWithdraw ? "did not withdraw" : "refused to spec"} "${spec.title}": ${spec.reason}. `)
  const lead = canAgain ? pageHop("Show the row in Later", target) : day
  return {
    id: `spec-${isWithdraw ? "withdraw" : "refused"}:${spec.id}:${spec.at}`, station, title: spec.title, word, headline: spec.reason, at: spec.at,
    isBlocked: false, target: canAgain ? spec.later : "", lead: canAgain ? SPEC_AGAIN : null, menu: [], ...(canAgain ? { opens: target } : {}),
    hop: hopOf(lead, [], day),
    canDismiss: true, canSnooze: true, severity: "needs",
  }
})

const isWaitingSpec = (item: Item): item is Extract<Item, { kind: "ticket" }> & { specSessionId: string } =>
  item.kind === "ticket" && item.isSpecWaiting === true && item.specSessionId !== undefined

/** A spec conversation Backlog says waits on Brian's reply: someone waits, so it stays until he replies (v2 15a). */
const specWaitingRowsOf = (inputs: NeedInputs): Raw[] => inputs.items.items.filter(isWaitingSpec).map((item) => {
  const station = inputs.stations.backlog
  const title = [item.key, item.title].filter(isWritten).join(" · ")
  return {
    id: `spec-waits:${item.id}:${item.specSessionId}`, station, title, word: "Waits on your reply", headline: "Backlog's spec conversation", at: inputs.items.publishedAt,
    isBlocked: true, target: "", lead: null, menu: [],
    hop: hopOf(sessionHop("Talk to the spec conversation", item.specSessionId, "", ""), [], talkToDayOf(quoteOf(station, title, "Waits on your reply", ""))),
    canDismiss: false, canSnooze: false, severity: "needs",
  }
})

/* ---------- the list ---------- */

const NOTHING_SET_ASIDE: ReadonlySet<string> = new Set()
const isSetAside = (inputs: NeedInputs, proposalId: string): boolean => (inputs.setAside ?? NOTHING_SET_ASIDE).has(proposalId)

/** Night is configuration (2026-09-30): what a worker asks while Night is on, or a question held in the night's window, raises no card; it stays a row and goes into Last night. */
const isQuietAtNight = (inputs: NeedInputs, held: DrawnCatchUpRow | undefined): boolean => {
  const window = inputs.state.night.window
  return isNightOn(inputs.state.night) || (window !== undefined && held !== undefined && held.window === window.afkEpoch)
}

const rawRowsOf = (inputs: NeedInputs): Raw[] => {
  const facts = factsOf(inputs.feed)
  const needing = facts.filter(isNeeding)
  const needingSessions = new Set(needing.flatMap((fact) => (fact.sessionId === null ? [] : [fact.sessionId])))
  const waiting = new Map(inputs.catchUp.waiting.map((row) => [row.workerId, row] as const))
  return [
    ...needing.map(workerRowOf(inputs, facts, waiting)),
    ...inputs.catchUp.waiting.filter((row) => row.state === "waiting" && !needingSessions.has(row.workerId)).map(doubleRowOf(inputs, facts)),
    ...inputs.proposals.filter((drawn) => !(drawn.kind === "ticket" && isSetAside(inputs, drawn.id))).map(northRowOf(inputs, facts)),
    ...inputs.goalProposals.filter((drawn) => drawn.status === "pending" || !isSetAside(inputs, drawn.id)).map(goalProposalRowOf(inputs, facts)),
    ...tidyRowsOf(inputs, facts),
    ...inputs.dayProposals.map(dayProposalRowOf(inputs)),
    ...tonightRowsOf(inputs),
    ...assistantRowsOf(inputs),
    ...startRowsOf(inputs),
    ...landRefusedRowsOf(inputs),
    ...reportRowsOf(inputs),
    ...lateWrapUpRowsOf(inputs),
    ...catchUpRowsOf(inputs),
    ...lastNightRowsOf(inputs),
    ...landRowsOf(inputs),
    ...closedPrRowsOf(inputs),
    ...specRefusedRowsOf(inputs),
    ...specWaitingRowsOf(inputs),
    ...unblockRowsOf(inputs),
  ]
}

const byNewest = (left: DrawnNeed, right: DrawnNeed): number => right.at - left.at
const byOldest = (left: DrawnNeed, right: DrawnNeed): number => left.at - right.at

/** The rulings' order inside a group: new first, newest on top; then where someone is blocked; then the rest, oldest first. */
const orderedRows = (rows: readonly DrawnNeed[]): DrawnNeed[] => [
  ...rows.filter((row) => row.isNew).sort(byNewest),
  ...rows.filter((row) => !row.isNew && row.isBlocked).sort(byOldest),
  ...rows.filter((row) => !row.isNew && !row.isBlocked).sort(byOldest),
]

/** Which group leads: the one with the newest unseen row; with nothing new, the one with the oldest blocked row; then the oldest row. */
const groupRank = (group: DrawnNeedGroup): [number, number] => {
  const fresh = group.rows.filter((row) => row.isNew)
  if (fresh.length > 0) return [0, -Math.max(...fresh.map((row) => row.at))]
  const blocked = group.rows.filter((row) => row.isBlocked)
  if (blocked.length > 0) return [1, Math.min(...blocked.map((row) => row.at))]
  return [2, Math.min(...group.rows.map((row) => row.at))]
}

const byRank = (left: DrawnNeedGroup, right: DrawnNeedGroup): number => {
  const [leftTier, leftAt] = groupRank(left)
  const [rightTier, rightAt] = groupRank(right)
  return leftTier === rightTier ? leftAt - rightAt : leftTier - rightTier
}

const isStanding = (state: State, now: Instant) => (row: Raw): boolean => !isDismissed(state.needs, row.id) && !isSnoozed(state.needs, row.id, now)

const LAST_NIGHT = "last-night:"

/** Night is configuration (2026-10-01): while Night is on every row is quiet, whatever its kind; one raised inside the night's window stays quiet after it. */
const isRaisedAtNight = (night: State["night"]) => (row: Raw): boolean => {
  const window = night.window
  if (window === undefined) return false
  if (window.endedAt === undefined) return true
  return row.at >= window.from && row.at < window.endedAt
}

const quietedAtNight = (inputs: NeedInputs) => (row: Raw): Raw => (isRaisedAtNight(inputs.state.night)(row) ? { ...row, isQuiet: true } : row)

/** A quiet row still counts and collects into the Last night row: how many, on its headline, and each by its title in what Talk to Day quotes. */
const withNightRecap = (rows: readonly Raw[]): Raw[] => {
  const quiet = rows.filter((row) => row.isQuiet === true && !row.id.startsWith(LAST_NIGHT))
  if (quiet.length === 0) return [...rows]
  const recap = `${quiet.length} more from the night in Needs you`
  const titles = quiet.map((row) => row.title).join("; ")
  return rows.map((row) => (row.id.startsWith(LAST_NIGHT)
    ? { ...row, headline: [row.headline, recap].join(" · "), hop: { ...row.hop, others: row.hop.others.map((hop) => (hop.label === TALK_TO_DAY ? { ...hop, compose: `${hop.compose}Also from the night: ${titles}. ` } : hop)) } }
    : row))
}

/** Needs you as the page draws it: every row that stands — not dismissed, not snoozed —, each new until Brian pressed or opened it, grouped by its station in the rulings' order. */
export const needsYouOf = (inputs: NeedInputs): DrawnNeedsYou => {
  const standing = rawRowsOf(inputs).filter(isStanding(inputs.state, inputs.now)).map(quietedAtNight(inputs))
  const rows = withNightRecap(standing).map((row): DrawnNeed => ({ ...row, isNew: !isSeen(inputs.state.needs, row.id), age: ageOf(Math.max(0, inputs.now - row.at)) }))
  const stations = [...new Map(rows.map((row) => [row.station.id, row.station] as const)).values()]
  const groups = stations.map((station): DrawnNeedGroup => {
    const own = orderedRows(rows.filter((row) => row.station.id === station.id))
    return { station, rows: own, newCount: own.filter((row) => row.isNew).length }
  }).sort(byRank)
  return { total: rows.length, newCount: rows.filter((row) => row.isNew).length, groups }
}

/** One row by its id, as the list last drew it — what Dismiss and Snooze check against. */
export const needIn = (needs: DrawnNeedsYou, id: string): DrawnNeed | undefined => needs.groups.flatMap((group) => group.rows).find((row) => row.id === id)

/* ---------- what he should know ---------- */

const isRecent = (now: Instant) => (know: DrawnKnow): boolean => now - know.at < KNOWN_FOR

/** To-know (needs-you rulings): a spec conversation Day asked for opened, a ticket it asked for specced, a pull request of a land merged — each a notice that fades, for a day. */
export const knowsOf = (inputs: Pick<NeedInputs, "state" | "items" | "prs" | "now">): DrawnKnow[] => {
  const speccing = inputs.state.specs.filter((spec) => spec.state === "speccing").map((spec): DrawnKnow => ({ id: `speccing:${spec.id}`, headline: clip(`Speccing · ${spec.key} · ${spec.title}`, 200), at: spec.at, sessionId: spec.sessionId }))
  const specced = inputs.state.specs.filter((spec) => spec.state === "speccing" && isSpecced(spec, inputs.items))
    .map((spec): DrawnKnow => ({ id: `specced:${spec.id}`, headline: clip(`Specced · ${spec.key} · ${spec.title}`, 200), at: inputs.items.publishedAt }))
  const landed = new Set(inputs.state.lands.flatMap((ask) => ask.prs))
  const merged = inputs.prs.items.filter((item) => item.isMerged && landed.has(item.number)).map((item): DrawnKnow => ({ id: `merged:${item.repository}#${item.number}`, headline: clip(`Merged · #${item.number} · ${item.title}`, 200), at: item.updatedAt }))
  return [...speccing, ...specced, ...merged].filter(isRecent(inputs.now))
}
