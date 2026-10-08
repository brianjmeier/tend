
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

const goneTicket = (id: string, before: Ticket | undefined): Ticket =>
  ({ ...(before ?? { id, title: id, body: "", text: "", url: null, project: null, parent: null, priority: "none", status: "backlog", state: "", cycle: null, blockedBy: [], assignee: null, updatedAt: "" }), isGone: true })

const withMemories = (tickets: Ticket[], memories: Map<string, Memory>): Subject[] =>
  tickets.map((ticket) => ({ ticket, memory: memories.get(ticket.id) ?? EMPTY_MEMORY }))

const withStacks = (subjects: Subject[], stacks: ReadonlyMap<string, readonly Stacked[]>): Subject[] =>
  subjects.map((subject) => {
    const { stacked: _, ...rest } = subject
    const standing = stacks.get(subject.ticket.id)
    return standing === undefined ? rest : { ...rest, stacked: standing }
  })

export const LANE_DRAFT = "draft"

const over = <T extends object>(base: T, changes: Partial<T>): T => Object.create(base, Object.getOwnPropertyDescriptors(changes)) as T

export type Store = ReturnType<typeof makeStore>

export const makeStore = (outer: Io) => {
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

  const core = makeLaneStore<Ticket, Subject, Proposal, LaneName, SwitchName, string, Report, Io>({ io: stamped, source, lanes, switches: SWITCHES, state: STATE, ledger: { station: "backlog", subjectOf: (s) => ({ id: s.ticket.id, url: s.ticket.url ?? NO_URL, title: s.ticket.title }) }, settle, handoff: fresh(), pace: { afterAct: "read" } })
  const io = core.io

  const rows = (): (Row & DeskFacts)[] => core.listed().map((s) => drawnRowOf(s, io.settings.me, io.now()))

  const update = async (id: string, patch: Patch) => {
    await io.tickets.update(id, patch)
    const { project, ...known } = patch
    core.amend(id, (s) => ({ ...s, ticket: { ...s.ticket, ...known, ...(project === null ? { project: null } : {}) } }))
    if (project !== undefined && project !== null) core.quicken()
  }

  const create = async (ticket: Draft): Promise<string> => {
    const id = await io.tickets.create(ticket)
    core.quicken()
    return id
  }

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
  const isLaneDraft = (id: string, which: string | null): boolean => which === LANE_DRAFT || (which === null && core.memoryOf(id).draft !== null)
  const stackedNamed = (id: string, which: string | null): Stacked => {
    const waiting = io.stacks.of(id)
    const named = which === null ? waiting[0] : waiting.find((each) => each.stackId === which)
    if (named === undefined) throw new Error(`${id} has nothing to post or discard by that name`)
    return named
  }

  const whyNotStart = (subject: Subject) => stops(startLane.rules, pressed(asStarted(subject)), io.settings.me)

  const actions = {
    spec:    (id: string, said: Said | null = null) => core.actions.press(id, "spec", said, { undoes: true }),
    start:   async (id: string, said: Said | null = null) => {
      const subject = core.subjectOf(id)
      if (subject === undefined) throw new Error(`${id} is no longer on the board. Refresh and try again.`)
      const refused = whyNotStart(subject)
      if (refused.length > 0) throw new Error(`Cannot start ${id}: ${reasonsOf(refused)}. Refresh and try again.`)
      if (!isNow(subject.ticket.status)) await update(id, { status: "inProgress" })
      return core.actions.press(id, "start", said)
    },
    open:    (id: string) => core.actions.tell(id, "start", "Open the pull request."),
    keep:    async (id: string) => {
      const subject = core.subjectOf(id)
      if (subject === undefined) throw new Error(`${id} is no longer on the board.`)
      await core.write(id, presses.postDone(core.memoryOf(id), stampOf(subject), "spec"))
    },
    answer:  core.actions.answer,
    notNow:  (id: string) => core.actions.mute(id, "*"),
    unmute:  core.actions.unmute,
    stop:    core.actions.stop,
    propose: async (id: string, proposal: StackInput): Promise<Stacked> => {
      if (core.subjectOf(id) === undefined) throw new Error(`${id} is no longer on the board.`)
      const stacked = await io.stacks.add(id, proposal)
      restack(id)
      return stacked
    },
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
    specced: async (id: string, body: string) => {
      const ticket = core.subjectOf(id)?.ticket ?? (await io.tickets.read(id))
      await io.tickets.comment(id, body)
      await core.write(id, presses.postDone(core.memoryOf(id), stampWithComment({ ticket, memory: core.memoryOf(id) }, body), "spec"))
    },
    adopt:   (id: string, lane: LaneName, session: Session) => core.actions.adopt(id, lane, session),
    setSwitch: core.actions.setSwitch,
  }

  return { io, read: core.read, rows, listed: core.listed, subjectOf: core.subjectOf, memoryOf: core.memoryOf, load: core.load, refresh: core.refresh, quicken: core.quicken, tick: core.tick, isRefreshDue: core.isRefreshDue, restingUntil: core.restingUntil, actions }
}
