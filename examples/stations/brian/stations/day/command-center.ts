import type { CommandCenterMode, CommandCenterSection } from "tend/kit"

import { needsCountOf, type DayDrawLike, type DrawnNeed, type DrawnWorker, type Hop } from "./presentation"
import { planningClockOf } from "./time"

export type DayCommandActions = {
  readonly openWorker: (worker: DrawnWorker) => void
  /** Needs you's hop: ↗ from ⌘K lands where the row's own ↗ does. */
  readonly openHop: (hop: Hop) => void
  readonly cut: (input: { name: string; start: number; end: number; purpose?: "afk" }) => void
  readonly startAfk: (name: string) => void
  readonly showNeeds: () => void
  readonly showAll: () => void
  readonly openLater: () => void
  readonly focusBlock: (id: string) => void
  readonly focusProposal: (id: string) => void
  readonly focusGoalProposal: (id: string) => void
}

const wordsMatch = (query: string, ...parts: string[]): boolean =>
  query === "" || query.toLowerCase().split(/\s+/).every((term) => parts.some((part) => part.toLowerCase().includes(term)))

type TimedTask = { name: string; start: number; end: number }

/** The person types their own words and a local hour. Day's zone decides the
 * instant; a DST gap is a refusal, the same rule a pointer drag uses. */
export const timedTaskOf = (query: string, draw: DayDrawLike): TimedTask | null => {
  const match = /^(.+?)\s+at\s+(\d{1,2}):([0-5]\d)(?:\s+for\s+(\d{1,3})m)?$/i.exec(query.trim())
  if (match === null) return null
  const name = match[1]!.trim()
  const hour = Number(match[2])
  if (name === "" || hour > 23) return null
  const local = `${String(hour).padStart(2, "0")}:${match[3]!}`
  const clock = planningClockOf({ zone: draw.zone })
  const start = clock.instantAt(clock.dayOf(draw.day.now), local)
  if (start.kind !== "at") return null
  const minutes = match[4] === undefined ? 60 : Number(match[4])
  if (minutes < 5 || minutes > 240) return null
  const end = start.at + minutes * 60 * 1000
  if (start.at < draw.day.rail.start || end > draw.day.rail.end) return null
  return { name, start: start.at, end }
}

/** A Needs you row in ⌘K: its words, its station and state, and its ↗. */
const needRowOf = (actions: DayCommandActions) => (row: DrawnNeed) => ({
  id: `need:${row.id}`,
  title: row.title,
  subtitle: [row.station.title, row.word, row.age].filter(Boolean).join(" · "),
  icon: "arrow_ur" as const,
  disabled: row.hop.lead.reason !== undefined,
  onSelect: () => actions.openHop(row.hop.lead),
})

export const dayCommandCenter = (draw: DayDrawLike, needing: readonly DrawnWorker[], actions: DayCommandActions): CommandCenterMode => {
  const proposals = draw.proposals
  const goalProposals = draw.goalProposals
  const attentionCount = needsCountOf(draw)
  const listed = draw.needsYou?.groups.flatMap((group) => group.rows)
  const goalSuggestionTitle = (proposal: DayDrawLike["goalProposals"][number]): string => proposal.status === "approved" ? proposal.ticket.title : proposal.line
  const goalSuggestionWord = (proposal: DayDrawLike["goalProposals"][number]): string => proposal.status === "approved" ? "Ticket suggestion" : "Goal suggestion"
  const needs = (): CommandCenterMode => listed === undefined ? legacyNeeds() : ({
    title: "Needs you",
    placeholder: "Find what waits on you…",
    search: (query): readonly CommandCenterSection[] => (draw.needsYou?.groups ?? []).map((group) => ({
      label: group.station.title,
      rows: group.rows.filter((row) => wordsMatch(query, row.title, row.word, row.headline, group.station.title)).map(needRowOf(actions)),
    })).filter((section) => section.rows.length > 0),
  })
  const legacyNeeds = (): CommandCenterMode => ({
    title: "Needs you",
    placeholder: "Find a Worker waiting on you…",
    search: (query): readonly CommandCenterSection[] => [{
      label: "Workers waiting on you",
      rows: needing.filter((worker) => wordsMatch(query, worker.title, worker.word, worker.age)).map((worker) => ({
        id: `needs:${worker.id}`,
        title: worker.title,
        subtitle: [worker.word, worker.age].filter(Boolean).join(" · "),
        icon: "arrow_ur" as const,
        disabled: worker.sessionId === undefined,
        onSelect: () => actions.openWorker(worker),
      })),
    }, {
      label: "Decisions on Day",
      rows: proposals.filter((proposal) => wordsMatch(query, proposal.line, proposal.scope.name, proposal.kind === "ticket" ? "ticket suggestion" : "goal proposal")).map((proposal) => ({
        id: `proposal:${proposal.id}`,
        title: proposal.line,
        subtitle: proposal.kind === "ticket" ? "Ticket suggestion" : `Goal proposed for ${proposal.scope.name}`,
        icon: "arrow_ur" as const,
        onSelect: () => actions.focusProposal(proposal.id),
      })).concat(goalProposals.filter((proposal) => wordsMatch(query, goalSuggestionTitle(proposal), proposal.sourceBlock, goalSuggestionWord(proposal))).map((proposal) => ({
        id: `goal-suggestion:${proposal.id}`,
        title: goalSuggestionTitle(proposal),
        subtitle: `${goalSuggestionWord(proposal)} · ${proposal.sourceBlock}`,
        icon: "arrow_ur" as const,
        onSelect: () => actions.focusGoalProposal(proposal.id),
      }))),
    }],
  })

  /** A draw from before Needs you: its rows read as they did. */
  const legacyRows = () => [
    ...needing.slice(0, 5).map((worker) => ({ id: `worker:${worker.id}`, title: worker.title, subtitle: ["needs you", worker.age].filter(Boolean).join(" · "), icon: "arrow_ur" as const, disabled: worker.sessionId === undefined, onSelect: () => actions.openWorker(worker) })),
          ...proposals.slice(0, 5).map((proposal) => ({ id: `proposal:${proposal.id}`, title: proposal.line, subtitle: proposal.kind === "ticket" ? "Ticket suggestion · needs you" : "Goal proposal · needs you", icon: "arrow_ur" as const, onSelect: () => actions.focusProposal(proposal.id) })),
          ...goalProposals.slice(0, 5).map((proposal) => ({ id: `goal-suggestion:${proposal.id}`, title: goalSuggestionTitle(proposal), subtitle: `${goalSuggestionWord(proposal)} · needs you`, icon: "arrow_ur" as const, onSelect: () => actions.focusGoalProposal(proposal.id) })),
  ]

  const create = (): CommandCenterMode => ({
    title: "Create a block",
    placeholder: "Task name at 14:00",
    search: (query): readonly CommandCenterSection[] => {
      const task = timedTaskOf(query, draw)
      return [{ label: "Create a block", rows: task === null ? [{
        id: "create-hint", title: "Type a task and time", subtitle: "For example, Review roadmap at 14:00", icon: "clock", disabled: true, onSelect: () => undefined,
      }] : [{
        id: "create-timed-block",
        title: `Create ${task.name}`,
        subtitle: `${planningClockOf({ zone: draw.zone }).timeOf(task.start)}–${planningClockOf({ zone: draw.zone }).timeOf(task.end)} · in Day`,
        icon: "plus",
        onSelect: () => actions.cut(task),
      }] }]
    },
  })

  const afk = (): CommandCenterMode => ({
    title: "Start AFK",
    placeholder: "Name this AFK period, or leave it blank…",
    search: (query): readonly CommandCenterSection[] => [{ label: "AFK", rows: [{
      id: "start-afk-now",
      title: query.trim() === "" ? "Start AFK now" : `Start ${query.trim()}`,
      subtitle: "The live span grows until Back",
      icon: "home",
      onSelect: () => actions.startAfk(query.trim()),
    }] }],
  })

  const scheduleAfk = (): CommandCenterMode => ({
    title: "Schedule AFK event",
    placeholder: "Coffee break at 14:00 for 20m",
    search: (query): readonly CommandCenterSection[] => {
      const event = timedTaskOf(query, draw)
      return [{ label: "Planned AFK", rows: event === null ? [{
        id: "afk-time-hint", title: "Name an event and its time", subtitle: "For example, Coffee break at 14:00 for 20m", icon: "clock", disabled: true, onSelect: () => undefined,
      }] : [{
        id: "plan-afk", title: `Plan ${event.name}`,
        subtitle: `${planningClockOf({ zone: draw.zone }).timeOf(event.start)}–${planningClockOf({ zone: draw.zone }).timeOf(event.end)} · actual AFK ends with Back`,
        icon: "clock", onSelect: () => actions.cut({ ...event, purpose: "afk" }),
      }] }]
    },
  })

  const organize = (): CommandCenterMode => ({
    title: "Organize Day",
    placeholder: "Find an arrangement action…",
    search: (query): readonly CommandCenterSection[] => [{
      label: "Arrange",
      rows: [
        { id: "show-needs", title: "Show only Workers who need you", subtitle: "Keep their blocks on the clock", icon: "search" as const, onSelect: actions.showNeeds },
        { id: "show-all", title: "Show every block", subtitle: "Return to the whole day", icon: "list" as const, onSelect: actions.showAll },
        { id: "later", title: "Plan from Later", subtitle: "Open Later to choose work", icon: "clock" as const, onSelect: actions.openLater },
        { id: "create", title: "Create a block at a time", subtitle: "Choose its name and hour", icon: "plus" as const, onSelect: create },
      ].filter((row) => wordsMatch(query, row.title, row.subtitle)),
    }],
  })

  return {
    title: "Day",
    placeholder: "Search Day or type ‘Review roadmap at 14:00’…",
    search: (query): readonly CommandCenterSection[] => {
      const task = timedTaskOf(query, draw)
      const sections: CommandCenterSection[] = [
        { label: "Needs you", rows: [
          { id: "needs", title: "Review what needs you", subtitle: `${attentionCount} waiting on you`, icon: "arrow_ur", disabled: attentionCount === 0, onSelect: needs },
          ...(listed ?? []).slice(0, 5).map(needRowOf(actions)),
          ...(listed === undefined ? legacyRows() : []),
        ] },
        { label: "Plan", rows: [
          { id: "create", title: "Create a block at a time", subtitle: "Name the work and its hour", icon: "plus", onSelect: create },
          { id: "organize", title: "Organize today's blocks", subtitle: "Filter attention, plan from Later, or create a block", icon: "list", onSelect: organize },
          { id: "afk", title: "Start AFK", subtitle: draw.afk === "on" ? "AFK is already on; use Back to end it" : "Name an open break or huddle", icon: "home", disabled: draw.afk === "on", onSelect: afk },
          { id: "schedule-afk", title: "Schedule AFK event", subtitle: "Give a break fixed planned hours", icon: "clock", onSelect: scheduleAfk },
        ] },
      ]
      if (query.trim() !== "") sections.push({ label: "Today", rows: draw.blocks.filter((block) => wordsMatch(query, block.title, block.spanLabel, block.headline, ...block.chips)).slice(0, 8).map((block) => ({
        id: `block:${block.id}`, title: block.title, subtitle: block.spanLabel, icon: "clock", onSelect: () => actions.focusBlock(block.id),
      })) })
      if (task !== null) sections.unshift({ label: "Create", rows: [{ id: "create-direct", title: `Create ${task.name}`, subtitle: `${planningClockOf({ zone: draw.zone }).timeOf(task.start)}–${planningClockOf({ zone: draw.zone }).timeOf(task.end)} · in Day`, icon: "plus", onSelect: () => actions.cut(task) }] })
      return sections.map((section) => ({ ...section, rows: section.rows.filter((row) => section.label === "Create" || wordsMatch(query, row.title, row.subtitle ?? "")) })).filter((section) => section.rows.length > 0)
    },
  }
}
