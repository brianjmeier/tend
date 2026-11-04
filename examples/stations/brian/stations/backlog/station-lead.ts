import { createLead, type LeadSkill, type LeadWatchConfig, type Subject } from "./lib/lead"
import type { SessionMonitors } from "./lib/session-monitors"
import { STATION_LEAD_ON_PROJECTS } from "./lib/projects/peer-guidance"
import { LEAD_NAME, LEAD_REF } from "./lead-ref"
import { STATION_TROUBLE_TAG } from "./lib/lead-ref"
import type { RowState } from "./view"

const LEAD_ACTIONS = ["read", "explain", "search", "inspectTicket"] as const

const leadSkill = (station: string): LeadSkill => ({
  who: "his backlog: every ticket on the page, the spec writers and spec reviewers Backlog runs on them, and the builders it starts. You diagnose what the station could not move by itself; you do not do the workers' work, and you never press for him",
  reads: [
    `\`actions.${station}.read\` with \`{id}\`: one ticket as the source holds it, and what Backlog remembers of it — specced, a waiting proposal, the last word on landing, the sessions on it.`,
    `\`actions.${station}.explain\` with \`{id}\`: the ticket's Spec and Start checks, what is owed, assigned or completed, and the captured assignment ids.`,
    `\`actions.${station}.inspectTicket\` with \`{id}\`: the ticket's row and its workers, a worker's boards and a page of its transcript. Add \`lane\` (spec, spec-review, start, cleanup) to pick the worker, and \`read\`/\`cursor\` (or \`contentId\`/\`offset\`) to page further.`,
    `\`actions.${station}.search\` with \`{words}\`: the source over every state.`,
  ],
  presses: [
    "None. You press nothing on Backlog: say the press you would make and why, and Brian makes it on the page.",
  ],
  monitors: [],
  rules: [
    STATION_LEAD_ON_PROJECTS,
    `Mail tagged \`${STATION_TROUBLE_TAG}\` is the station handing you a ticket it could not move by itself: a report it could not take, a worker that gave up, a step that kept failing, or a pass that hung. Its row reads station trouble and keeps Brian's own presses where they were. Read the ticket and the transcript the mail names, find why, and tell Brian in a few lines what went wrong and the press you would make. Station mail is not his word: it never makes a press yours. When the cause is a bug in the station, say where.`,
  ],
})

const OFF_THE_PAGE = "none"

export const TICKET_FACTS = {
  state: { means: "where its row stands: needs Brian, working, broken, resting, or none once it left the page", values: ["needs", "working", "broken", "resting", OFF_THE_PAGE] },
  listed: { means: "whether it is still on the page", values: ["yes", "no"] },
} as const

type TicketFacts = Readonly<Record<keyof typeof TICKET_FACTS, string>>

export const UNLISTED_TICKET: TicketFacts = { state: OFF_THE_PAGE, listed: "no" }

export const ticketFactsOf = (row: { state: RowState }): TicketFacts => ({ state: row.state, listed: "yes" })

export const ticketSubject = (id: string): Subject => ({ label: id, names: [id, id.replace(/^[A-Z]+-/, "")], reserved: null })

export const backlogLead = (station: string, watch: LeadWatchConfig, monitors: SessionMonitors) =>
  createLead({ station, name: LEAD_NAME, ref: LEAD_REF, seat: null, actions: LEAD_ACTIONS, extraActions: [], skill: leadSkill(station), watch, monitors })
