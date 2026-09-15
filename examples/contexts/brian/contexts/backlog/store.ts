// store.ts — the lane store over one ticket source: its read, its ghosts, and the presses only a ticket has. Imports memory, lanes, view, sources/contract, lib/lanes.

import { lanes, settle, type Io } from "./lanes"
import { makeLaneStore, type Source } from "./lib/lanes/store"
import { EMPTY_MEMORY, presses, STATE, SWITCHES, type Brief, type LaneName, type Memory, type Report, type Subject, type SwitchName } from "./memory"
import { stampOf } from "./rules"
import type { Rank, Ticket } from "./sources/contract"
import { rowOf, type Row } from "./view"

export const fingerprintOf = (subjects: Subject[]) => subjects.map((s) => `${s.ticket.id}@${s.ticket.updatedAt}:${s.ticket.rank}:${s.ticket.blockedBy.join("+")}`).join(" ")

/** A ticket the source no longer lists, remembered by its last read — or, before any, by its name alone. */
const goneTicket = (id: string, before: Ticket | undefined): Ticket =>
  ({ ...(before ?? { id, title: id, body: "", url: null, project: null, size: null, blockedBy: [], assignee: null, rank: null, updatedAt: "" }), isGone: true })

export const withMemories = (tickets: Ticket[], memories: Map<string, Memory>): Subject[] =>
  tickets.map((ticket) => ({ ticket, memory: memories.get(ticket.id) ?? EMPTY_MEMORY }))

export type Store = ReturnType<typeof makeStore>

export const makeStore = (io: Io) => {
  const source: Source<Ticket, Subject, Brief, LaneName, string> = {
    read: io.tickets.list,
    build: withMemories,
    keyOf: (s) => s.ticket.id,
    stampOf,
    ghost: (id, before, memory) => ({ ticket: goneTicket(id, before?.ticket), memory }),
    fingerprint: fingerprintOf,
    label: (id) => id,
    isListed: (s) => !s.ticket.isGone,
  }

  const core = makeLaneStore<Ticket, Subject, Brief, LaneName, SwitchName, string, Report, Io>({ io, source, lanes, switches: SWITCHES, state: STATE, settle })

  const rows = (): Row[] => core.listed().map((s) => rowOf(s, io.settings.me, core.read().switches))

  const actions = {
    groom:   (id: string, words: string | null = null) => core.actions.press(id, "groom", words),
    start:   (id: string, words: string | null = null) => core.actions.press(id, "start", words),
    send:    (id: string, words: string) => core.actions.press(id, "start", words),
    answer:  core.actions.answer,
    // Not now is a mute for good; the source keeps the ticket, Tend keeps it off the page.
    notNow:  (id: string) => core.actions.mute(id, "*"),
    unmute:  core.actions.unmute,
    discard: core.actions.discard,
    stop:    core.actions.stop,
    // A brief drafted at an older edit is not posted: the ticket changed under it, and a fresh groom is asked for.
    post:    async (id: string) => {
      const subject = core.subjectOf(id)
      const draft = core.memoryOf(id).draft
      if (subject === undefined || draft === null) throw new Error(`${id} has no brief to post`)
      if (draft.stamp !== subject.ticket.updatedAt) {
        await core.actions.discard(id)
        return core.actions.press(id, "groom", null)
      }
      await io.tickets.comment(id, draft.body)
      await core.write(id, presses.postDone(core.memoryOf(id), draft.stamp, "groom"))
      core.quicken()
    },
    // A rank is written where the source holds it; the next read shows it back. Filing a new ticket ends its grooming.
    file:    async (id: string, rank: Rank) => {
      await io.tickets.file(id, rank)
      core.amend(id, (s) => ({ ...s, ticket: { ...s.ticket, rank } }))
      core.quicken()
    },
    setSwitch: core.actions.setSwitch,
  }

  return { read: core.read, rows, load: core.load, refresh: core.refresh, quicken: core.quicken, tick: core.tick, isRefreshDue: core.isRefreshDue, restingUntil: core.restingUntil, actions }
}
