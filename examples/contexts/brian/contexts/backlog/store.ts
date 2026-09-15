// store.ts — the lane store over one ticket source: its read, its ghosts, and the presses only a ticket has. Imports memory, rules, lanes, view, sources/contract, lib/lanes.

import { lanes, settle, type Io } from "./lanes"
import { fresh } from "./lib/lanes/lane"
import { makeLaneStore, type Source } from "./lib/lanes/store"
import { EMPTY_MEMORY, presses, STATE, SWITCHES, type LaneName, type Memory, type Report, type Session, type Spec, type Subject, type SwitchName } from "./memory"
import { isNow, stampOf } from "./rules"
import type { Patch, Ticket } from "./sources/contract"
import { rowOf, type Row } from "./view"

export const fingerprintOf = (subjects: Subject[]) =>
  subjects.map((s) => `${s.ticket.id}@${stampOf(s)}:${s.ticket.status}:${s.ticket.priority}:${s.ticket.parent}:${s.ticket.blockedBy.join("+")}`).join(" ")

/** A ticket the source no longer lists, remembered by its last read — or, before any, by its name alone. */
const goneTicket = (id: string, before: Ticket | undefined): Ticket =>
  ({ ...(before ?? { id, title: id, body: "", text: "", url: null, project: null, parent: null, priority: "none", status: "backlog", state: "", cycle: null, blockedBy: [], assignee: null, updatedAt: "" }), isGone: true })

export const withMemories = (tickets: Ticket[], memories: Map<string, Memory>): Subject[] =>
  tickets.map((ticket) => ({ ticket, memory: memories.get(ticket.id) ?? EMPTY_MEMORY }))

export type Store = ReturnType<typeof makeStore>

export const makeStore = (io: Io) => {
  const source: Source<Ticket, Subject, Spec, LaneName, string> = {
    read: () => io.tickets.list(io.filter()),
    build: withMemories,
    keyOf: (s) => s.ticket.id,
    stampOf,
    ghost: (id, before, memory) => ({ ticket: goneTicket(id, before?.ticket), memory }),
    fingerprint: fingerprintOf,
    label: (id) => id,
    isListed: (s) => !s.ticket.isGone,
  }

  // Every lane starts its own session: the spec worker's conversation stays the ticket's, and a builder is asked for afresh. The one seam to try continuity at.
  const core = makeLaneStore<Ticket, Subject, Spec, LaneName, SwitchName, string, Report, Io>({ io, source, lanes, switches: SWITCHES, state: STATE, settle, handoff: fresh() })

  const rows = (): Row[] => core.listed().map((s) => rowOf(s, io.settings.me, core.read().switches, io.now()))

  // A press writes to the source, amends the row before the source confirms it, and quickens the next read.
  const update = async (id: string, patch: Patch) => {
    await io.tickets.update(id, patch)
    core.amend(id, (s) => ({ ...s, ticket: { ...s.ticket, ...patch } }))
    core.quicken()
  }

  const actions = {
    // Spec again is a press of Brian's will: the standing spec is undone, and the worker is told to spec afresh.
    spec:    (id: string, words: string | null = null) => core.actions.press(id, "spec", words, { undoes: true }),
    // A press of Start on a Next or Later ticket moves it into Now first; Start alone only ever picks Now.
    start:   async (id: string, words: string | null = null) => {
      const subject = core.subjectOf(id)
      if (subject !== undefined && !isNow(subject.ticket.status)) await update(id, { status: "inProgress" })
      return core.actions.press(id, "start", words)
    },
    go:      core.actions.go,
    answer:  core.actions.answer,
    // Not now is a mute for good; the source keeps the ticket, Tend keeps it off the page.
    notNow:  (id: string) => core.actions.mute(id, "*"),
    unmute:  core.actions.unmute,
    discard: core.actions.discard,
    stop:    core.actions.stop,
    // Post puts the drafted spec on the ticket and marks it specced at the text it stands at; a ticket edited since reads `changed since spec`, never unspecced.
    post:    async (id: string) => {
      const subject = core.subjectOf(id)
      const draft = core.memoryOf(id).draft
      if (subject === undefined || draft === null) throw new Error(`${id} has no spec to post`)
      await io.tickets.comment(id, draft.body)
      await core.write(id, presses.postDone(core.memoryOf(id), stampOf(subject), "spec"))
      core.quicken()
    },
    update,
    // A Worker that took the ticket up on its own hands its session over, as the lane's.
    adopt:   (id: string, lane: LaneName, session: Session) => core.actions.adopt(id, lane, session),
    setSwitch: core.actions.setSwitch,
  }

  return { read: core.read, rows, load: core.load, refresh: core.refresh, quicken: core.quicken, tick: core.tick, isRefreshDue: core.isRefreshDue, restingUntil: core.restingUntil, actions }
}
