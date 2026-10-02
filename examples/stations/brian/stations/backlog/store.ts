// store.ts — the lane store over one ticket source: its read (with the open asks folded in), its ghosts, the presses only a ticket has, and what Post does with each kind of proposal; every landing and hold goes to the ledger. Imports memory, rules, lanes, view, asks, conversation, sources/contract, lib/lanes.

import { withAsks } from "./asks"
import { withConversations } from "./conversation"
import { lanes, settle, startLane, type Io } from "./lanes"
import { fresh, pressed, type Said } from "./lib/lanes/lane"
import { reasonsOf, stops } from "./lib/lanes/rules"
import { makeLaneStore, type Acting, type Source } from "./lib/lanes/store"
import { EMPTY_MEMORY, NO_URL, presses, STATE, SWITCHES, type LaneName, type Memory, type Proposal, type Report, type Session, type Subject, type SwitchName } from "./memory"
import { isNow, stampOf, stampWithComment } from "./rules"
import type { Draft, Patch, Ticket } from "./sources/contract"
import type { StackInput, Stacked } from "./stacks"
import { asStarted, drawnRowOf, type DeskFacts, type Row } from "./view"

const fingerprintOf = (subjects: Subject[]) =>
  subjects.map((s) => `${s.ticket.id}@${stampOf(s)}:${s.ticket.status}:${s.ticket.priority}:${s.ticket.parent}:${s.ticket.blockedBy.join("+")}`).join(" ")

/** A ticket the source no longer lists, remembered by its last read — or, before any, by its name alone. */
const goneTicket = (id: string, before: Ticket | undefined): Ticket =>
  ({ ...(before ?? { id, title: id, body: "", text: "", url: null, project: null, parent: null, priority: "none", status: "backlog", state: "", cycle: null, blockedBy: [], assignee: null, updatedAt: "" }), isGone: true })

const withMemories = (tickets: Ticket[], memories: Map<string, Memory>): Subject[] =>
  tickets.map((ticket) => ({ ticket, memory: memories.get(ticket.id) ?? EMPTY_MEMORY }))

/** The subjects with the held writes stacked on each; a ticket with none carries none. */
const withStacks = (subjects: Subject[], stacks: ReadonlyMap<string, readonly Stacked[]>): Subject[] =>
  subjects.map((subject) => {
    const { stacked: _, ...rest } = subject
    const standing = stacks.get(subject.ticket.id)
    return standing === undefined ? rest : { ...rest, stacked: standing }
  })

/** The id Post and Discard name the lane's own held spec by, beside the stacked writes. */
export const LANE_DRAFT = "draft"

/** The base with these members changed and the rest reached through it as they are — a getter stays a getter, read when asked, not now. */
const over = <T extends object>(base: T, changes: Partial<T>): T => Object.create(base, Object.getOwnPropertyDescriptors(changes)) as T

export type Store = ReturnType<typeof makeStore>

export const makeStore = (outer: Io) => {
  // Every change Tend makes to a ticket is stamped at this boundary, so no lane and no verb can forget to: the ticket's lanes wait for a read that began after it. Everyone writes through this store's `io`.
  const stamped = (acting: Acting<string>): Io => ({ ...outer, tickets: over(outer.tickets, { comment: acting(outer.tickets.comment), update: acting(outer.tickets.update) }) })

  const source: Source<Ticket, Subject, Proposal, LaneName, string> = {
    read: () => io.tickets.list(io.filter()),
    build: (tickets, memories) => withStacks(withConversations(withAsks(withMemories(tickets, memories), io.asks()), io.conversations()), io.stacks.all()),
    keyOf: (s) => s.ticket.id,
    stampOf,
    ghost: (id, before, memory) => ({ ticket: goneTicket(id, before?.ticket), memory }),
    fingerprint: fingerprintOf,
    label: (id) => id,
    isListed: (s) => !s.ticket.isGone,
  }

  // Every lane starts its own session: the spec worker's conversation stays the ticket's, and a builder is asked for afresh. The one seam to try continuity at.
  // The source prices nothing: a ticket Tend changed is read again in the same tick, so the lanes see the act now.
  const core = makeLaneStore<Ticket, Subject, Proposal, LaneName, SwitchName, string, Report, Io>({ io: stamped, source, lanes, switches: SWITCHES, state: STATE, ledger: { station: "backlog", subjectOf: (s) => ({ id: s.ticket.id, url: s.ticket.url ?? NO_URL, title: s.ticket.title }) }, settle, handoff: fresh(), pace: { afterAct: "read" } })
  const io = core.io

  const rows = (): (Row & DeskFacts)[] => core.listed().map((s) => drawnRowOf(s, io.settings.me, io.now()))

  // A press writes to the source and amends the row before the source confirms it; the write quickens the next read.
  const update = async (id: string, patch: Patch) => {
    await io.tickets.update(id, patch)
    core.amend(id, (s) => ({ ...s, ticket: { ...s.ticket, ...patch } }))
  }

  // A ticket Tend creates is Brian's; the source names it and the next read lists it.
  const create = async (ticket: Draft): Promise<string> => {
    const id = await io.tickets.create(ticket)
    core.quicken()
    return id
  }

  /** What Post does with each kind of proposal; a spec is posted as a comment and marks the ticket specced at the text it stands at. */
  const APPLY: { [K in Proposal["kind"]]: (id: string, proposal: Extract<Proposal, { kind: K }>) => Promise<void> } = {
    spec: async (id, proposal) => {
      const subject = core.subjectOf(id)
      if (subject === undefined) throw new Error(`${id} is no longer on the board.`)
      await io.tickets.comment(id, proposal.body)
      await core.write(id, presses.postDone(core.memoryOf(id), stampWithComment(subject, proposal.body), "spec"))
    },
    comment: async (_id, proposal) => { await io.tickets.comment(proposal.id, proposal.text) },
    create: async (_id, proposal) => { for (const ticket of proposal.tickets) await create(ticket) },
    update: async (_id, proposal) => { await update(proposal.id, proposal.patch) },
  }

  // A session of ours that proposed hears what became of it; a builder is Workers' and is not spoken to from here — its brief says so. The spec itself is the worker's last word, so nothing follows it.
  const proposerOf = (id: string, draft: Pick<Proposal, "kind" | "by">): Session | undefined => {
    if (draft.by === undefined || draft.kind === "spec") return undefined
    const memory = core.memoryOf(id)
    const proposer = memory.sessions[draft.by]
    return proposer === undefined ? undefined : core.ownedSessions(memory).find((session) => session.id === proposer.id)
  }
  const tellProposer = async (id: string, draft: Pick<Proposal, "kind" | "by">, words: string) => {
    const session = proposerOf(id, draft)
    if (session !== undefined) await io.workers.send(session, words, ["brief"])
  }

  const restack = (id: string) => core.amend(id, (s) => ({ ...s, stacked: io.stacks.of(id) }))
  /** Post and Discard name the lane's held spec, or, naming nothing, take it first while it waits. */
  const isLaneDraft = (id: string, which: string | null): boolean => which === LANE_DRAFT || (which === null && core.memoryOf(id).draft !== null)
  /** The stacked write named, else the first waiting; none is refused. */
  const stackedNamed = (id: string, which: string | null): Stacked => {
    const waiting = io.stacks.of(id)
    const named = which === null ? waiting[0] : waiting.find((each) => each.stackId === which)
    if (named === undefined) throw new Error(`${id} has nothing to post or discard by that name`)
    return named
  }

  /** What Start would still refuse once the press has moved the ticket into Now — a wait is not a refusal, the press stands behind it: asked before anything is written to the source. */
  const whyNotStart = (subject: Subject) => stops(startLane.rules, pressed(asStarted(subject)), io.settings.me)

  const actions = {
    // Spec again is a press of Brian's will: the standing spec is undone, and the worker is told to spec afresh.
    spec:    (id: string, said: Said | null = null) => core.actions.press(id, "spec", said, { undoes: true }),
    // A press of Start on a Next or Later ticket moves it into Now first; Start alone only ever picks Now. A refused press writes nothing.
    start:   async (id: string, said: Said | null = null) => {
      const subject = core.subjectOf(id)
      if (subject === undefined) throw new Error(`${id} is no longer on the board. Refresh and try again.`)
      const refused = whyNotStart(subject)
      if (refused.length > 0) throw new Error(`Cannot start ${id}: ${reasonsOf(refused)}. Refresh and try again.`)
      if (!isNow(subject.ticket.status)) await update(id, { status: "inProgress" })
      return core.actions.press(id, "start", said)
    },
    // Open tells the builder that held its branch to open the pull request; it files `done` and the row lands. The builder is Workers' session, spoken to here on Brian's press alone.
    open:    (id: string) => core.actions.tell(id, "start", "Open the pull request."),
    // Spec stands is Brian's word that what changed since the spec is no change to it: the ticket is handled at today's text, the write a Post makes — no worker, no comment.
    keep:    async (id: string) => {
      const subject = core.subjectOf(id)
      if (subject === undefined) throw new Error(`${id} is no longer on the board.`)
      await core.write(id, presses.postDone(core.memoryOf(id), stampOf(subject), "spec"))
    },
    answer:  core.actions.answer,
    // Not now is a mute for good; the source keeps the ticket, Tend keeps it off the page.
    notNow:  (id: string) => core.actions.mute(id, "*"),
    unmute:  core.actions.unmute,
    stop:    core.actions.stop,
    // A write a session holds for Brian waits here, stacked (DAY-03 ruling 2): several wait on a ticket at once, each posted or discarded by its own id.
    propose: async (id: string, proposal: StackInput): Promise<Stacked> => {
      if (core.subjectOf(id) === undefined) throw new Error(`${id} is no longer on the board.`)
      const stacked = await io.stacks.add(id, proposal)
      restack(id)
      return stacked
    },
    // Post applies one waiting proposal to the source — the one named, else the lane's held spec, else the first stacked; a ticket edited since a posted spec reads `changed since spec`, never unspecced.
    post:    async (id: string, which: string | null = null) => {
      const draft = core.memoryOf(id).draft
      if (isLaneDraft(id, which)) {
        if (draft === null) throw new Error(`${id} has nothing to post`)
        await (APPLY[draft.kind] as (id: string, proposal: Proposal) => Promise<void>)(id, draft)
        await core.write(id, presses.discard(core.memoryOf(id)))
        await tellProposer(id, draft, `A person posted your ${draft.kind} on ${id}; it is on ${io.tickets.name} now.`)
        return
      }
      const stacked = stackedNamed(id, which)
      await (APPLY[stacked.kind] as (id: string, proposal: Proposal) => Promise<void>)(id, stacked)
      await io.stacks.take(id, stacked.stackId)
      restack(id)
      await tellProposer(id, stacked, `A person posted your ${stacked.kind} on ${id}; it is on ${io.tickets.name} now.`)
    },
    discard: async (id: string, which: string | null = null) => {
      const draft = core.memoryOf(id).draft
      if (isLaneDraft(id, which)) {
        await core.actions.discard(id)
        if (draft !== null) await tellProposer(id, draft, `A person discarded your ${draft.kind} on ${id}.`)
        return
      }
      const stacked = stackedNamed(id, which)
      await io.stacks.take(id, stacked.stackId)
      restack(id)
      await tellProposer(id, stacked, `A person discarded your ${stacked.kind} on ${id}.`)
    },
    update,
    create,
    // A spec written with Brian in a spec conversation lands as a Post of a held spec does — the comment, and the ticket specced at the text it makes — whether or not the page lists the ticket yet.
    specced: async (id: string, body: string) => {
      const ticket = core.subjectOf(id)?.ticket ?? (await io.tickets.read(id))
      await io.tickets.comment(id, body)
      await core.write(id, presses.postDone(core.memoryOf(id), stampWithComment({ ticket, memory: core.memoryOf(id) }, body), "spec"))
    },
    // A Worker that took the ticket up on its own hands its session over, as the lane's.
    adopt:   (id: string, lane: LaneName, session: Session) => core.actions.adopt(id, lane, session),
    setSwitch: core.actions.setSwitch,
  }

  return { io, read: core.read, rows, listed: core.listed, subjectOf: core.subjectOf, memoryOf: core.memoryOf, load: core.load, refresh: core.refresh, quicken: core.quicken, tick: core.tick, isRefreshDue: core.isRefreshDue, restingUntil: core.restingUntil, actions }
}
