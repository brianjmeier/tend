/**
 * A2a: a worker proposes its goal; Brian approves. A worker Day stamped
 * proposes a north for its block's scope; the proposal stands until Brian
 * agrees it (the north written through agreeNorth, the history keeping who
 * proposed it), edits it, or dismisses it. A ticket it suggests is filed only
 * on Brian's press, through the publisher's inbox. The proposal record, its
 * states and the approval are code; only the words are the worker's.
 */

import { describe, expect, test } from "bun:test"

import type { Asked } from "./asked"
import type { Block, BlockName } from "./block"
import { FILE_TICKET, type Items } from "./lib/published-items"
import { decodeState, EMPTY_STATE, encodeState, type State } from "./memory"
import { agreeNorth } from "./north"
import { agreedProposalState, decodeProposal, dismissedState, encodeProposal, NO_TICKET, proposedState, stampedBlockOf, ticketAskedState, ticketsFiledState, type NorthProposal, type Seat } from "./proposal"
import type { WorkerStart } from "./start"

const at = (time: string): number => Date.parse(`2026-09-21T${time}:00-03:00`)

const TICKET: BlockName = { kind: "ticket", id: "t-10", key: "ONE-10", title: "Wire the cut", isDone: false }
const TEXT: BlockName = { kind: "text", line: "Tidy the notes", isResolving: false }
const block = (id: string, name: BlockName): Block => ({ id, name, start: at("13:00"), end: at("15:00"), reason: "", repository: "" })

const ITEMS: Items = {
  source: "Tracker · ONE",
  publishedAt: at("10:00"),
  items: [
    { kind: "ticket", id: "t-10", key: "ONE-10", title: "Wire the cut", isDone: false, url: "", repository: "tend" },
    { kind: "project", id: "p-day", key: "", title: "Bring the Day station to life", isDone: false, url: "", repository: "tend", tickets: [{ id: "t-10", key: "ONE-10", title: "Wire the cut", isDone: false }] },
  ],
}

const TEND = { kind: "project" as const, id: "p-tend", name: "Tend" }
const DAY = { kind: "project" as const, id: "p-day", name: "Bring the Day station to life" }

const ASKED: WorkerStart = { state: "asked", requestId: "start-b-notes-1", block: "b-notes", at: at("10:00") }
const ACCEPTED: WorkerStart = { state: "accepted", requestId: "start-b-wire-1", slot: "slot-7", block: "b-wire", at: at("10:00") }
const REFUSED: WorkerStart = { state: "refused", requestId: "start-b-gone-1", refusal: "No.", block: "b-gone", at: at("10:00") }
const SEATS: Seat[] = [
  { slot: "slot-3", sessionId: "s-notes", requestId: "start-b-notes-1" },
  { slot: "slot-7", sessionId: "s-wire" },
  { slot: "slot-9", sessionId: "s-gone", requestId: "start-b-gone-1" },
  { slot: "slot-11", sessionId: "s-stranger" },
]

const dayOf = (over: Partial<State> = {}): State => ({ ...EMPTY_STATE, blocks: [block("b-notes", TEXT), block("b-wire", TICKET)], starts: [ASKED, ACCEPTED, REFUSED], ...over })
const agent = (sessionId: string) => ({ kind: "agent" as const, sessionId })

describe("who may propose: a worker Day stamped into a block", () => {
  test("a session is placed by the request Day asked its worker by, or by the slot Workers answered with", () => {
    expect(stampedBlockOf([ASKED, ACCEPTED, REFUSED], SEATS, "s-notes")).toBe("b-notes")
    expect(stampedBlockOf([ASKED, ACCEPTED, REFUSED], SEATS, "s-wire")).toBe("b-wire")
  })

  test("a session Day never stamped, or whose start was refused, stands nowhere", () => {
    expect(stampedBlockOf([ASKED, ACCEPTED, REFUSED], SEATS, "s-stranger")).toBe("")
    expect(stampedBlockOf([ASKED, ACCEPTED, REFUSED], SEATS, "s-gone")).toBe("")
    expect(stampedBlockOf([ASKED, ACCEPTED, REFUSED], SEATS, "s-nobody")).toBe("")
  })

  test("a caller not on the roster is refused, and so is Brian: he writes a north with ✎ or +", () => {
    expect(() => proposedState(dayOf(), agent("s-stranger"), { scope: TEND, line: "Ship it." }, SEATS, ITEMS, at("10:40"))).toThrow("Not on today's roster.")
    expect(() => proposedState(dayOf(), { kind: "user" }, { scope: TEND, line: "Ship it." }, SEATS, ITEMS, at("10:40"))).toThrow("Brian writes a north with ✎ or +; proposing one is a worker's act.")
  })
})

describe("a proposal", () => {
  test("lands as a record — scope, line, who proposed it, from which block, when, and the ticket it suggests — logged, and writes no north", () => {
    const proposed = proposedState(dayOf(), agent("s-notes"), { scope: TEND, line: "Tidy notes into the intake flow.", ticket: "Fold the intake notes into the flow" }, SEATS, ITEMS, at("10:40"))
    expect(proposed.proposals).toEqual([{
      id: `p-${at("10:40").toString(36)}-0`, scope: TEND, line: "Tidy notes into the intake flow.", proposedBy: "s-notes", block: "b-notes", at: at("10:40"),
      ticket: { title: "Fold the intake notes into the flow", filing: "suggested", note: "" },
    }])
    expect(proposed.norths).toEqual([])
    expect(proposed.approvals).toEqual([])
    expect(proposed.log.at(-1)).toEqual({ at: at("10:40"), what: "north proposed · Tend · Tidy notes into the intake flow.", refers: { kind: "none", id: "" } })
    expect(proposed.undo).toEqual(EMPTY_STATE.undo)
  })

  test("without a ticket it suggests none", () => {
    const proposed = proposedState(dayOf(), agent("s-notes"), { scope: TEND, line: "Ship it." }, SEATS, ITEMS, at("10:40"))
    expect(proposed.proposals[0]!.ticket).toEqual(NO_TICKET)
  })

  test("the same worker proposing again for the same scope replaces its own; another worker's stands beside it", () => {
    const first = proposedState(dayOf(), agent("s-notes"), { scope: DAY, line: "First try." }, SEATS, ITEMS, at("10:40"))
    const theirs = proposedState(first, agent("s-wire"), { scope: DAY, line: "The wire's view." }, SEATS, ITEMS, at("10:41"))
    const again = proposedState(theirs, agent("s-notes"), { scope: DAY, line: "Second try." }, SEATS, ITEMS, at("10:42"))
    expect(again.proposals.map((proposal) => [proposal.proposedBy, proposal.line])).toEqual([["s-wire", "The wire's view."], ["s-notes", "Second try."]])
  })

  test("a block that belongs to a project proposes for that project alone; a line of text may name any scope", () => {
    expect(() => proposedState(dayOf(), agent("s-wire"), { scope: TEND, line: "Elsewhere." }, SEATS, ITEMS, at("10:40"))).toThrow("Your block answers to the north of Bring the Day station to life: propose it for that scope.")
    expect(proposedState(dayOf(), agent("s-wire"), { scope: DAY, line: "Here." }, SEATS, ITEMS, at("10:40")).proposals).toHaveLength(1)
    expect(proposedState(dayOf(), agent("s-notes"), { scope: { kind: "repo", id: "tend", name: "tend" }, line: "Anywhere." }, SEATS, ITEMS, at("10:40")).proposals).toHaveLength(1)
  })

  test("a line that is not one line, or a ticket that is not, is refused", () => {
    expect(() => proposedState(dayOf(), agent("s-notes"), { scope: TEND, line: "Finish.\nThen test." }, SEATS, ITEMS, at("10:40"))).toThrow("A north is one line of at most 200 characters, with nothing around it.")
    expect(() => proposedState(dayOf(), agent("s-notes"), { scope: TEND, line: "Ship it.", ticket: "One\nTwo" }, SEATS, ITEMS, at("10:40"))).toThrow("A suggested ticket is one line of at most 200 characters, with nothing around it.")
    expect(() => proposedState(dayOf(), agent("s-notes"), { scope: { ...TEND, id: "" }, line: "Ship it." }, SEATS, ITEMS, at("10:40"))).toThrow("A scope is a project, a repo or a station, with its id and its name, each one line.")
  })
})

const proposalOf = (over: Partial<NorthProposal> = {}): NorthProposal => ({ id: "p-1", scope: TEND, line: "Tidy notes into the intake flow.", proposedBy: "s-notes", block: "b-notes", at: at("10:40"), ticket: NO_TICKET, ...over })

describe("Brian agrees, edits or dismisses", () => {
  test("agree writes the proposed line through agreeNorth — revision, history with who proposed it, Brian the approver — logs it the way ✎ does, and the proposal is gone", () => {
    const agreed = agreedProposalState(dayOf({ proposals: [proposalOf()] }), "p-1", "", at("10:45"))
    expect(agreed.proposals).toEqual([])
    expect(agreed.norths).toEqual([{ scope: TEND, line: "Tidy notes into the intake flow.", agreedAt: at("10:45"), revision: 1, history: [{ line: "Tidy notes into the intake flow.", at: at("10:45"), proposedBy: "s-notes" }] }])
    expect(agreed.approvals).toEqual([{ scope: TEND, revision: 1, steer: [], approver: { kind: "user" }, intents: [], at: at("10:45") }])
    expect(agreed.log.at(-1)).toEqual({ at: at("10:45"), what: "north agreed · Tend · Tidy notes into the intake flow.", refers: { kind: "north", id: "project:p-tend" } })
  })

  test("an edit agrees Brian's words instead, still recording who proposed it; a standing north moves to its next revision", () => {
    const standing = agreeNorth([], { scope: TEND, line: "The first flow.", steer: [], approver: { kind: "user" }, at: at("09:05") }).norths
    const agreed = agreedProposalState(dayOf({ norths: standing, proposals: [proposalOf()] }), "p-1", "Notes into the intake flow, then stop.", at("10:45"))
    expect(agreed.norths[0]).toMatchObject({ line: "Notes into the intake flow, then stop.", revision: 2 })
    expect(agreed.norths[0]!.history.at(-1)).toEqual({ line: "Notes into the intake flow, then stop.", at: at("10:45"), proposedBy: "s-notes" })
  })

  test("agreeing the line already standing writes no revision and clears the proposal", () => {
    const standing = agreeNorth([], { scope: TEND, line: "Tidy notes into the intake flow.", steer: [], approver: { kind: "user" }, at: at("09:05") }).norths
    const agreed = agreedProposalState(dayOf({ norths: standing, proposals: [proposalOf()] }), "p-1", "", at("10:45"))
    expect(agreed.norths).toEqual(standing)
    expect(agreed.proposals).toEqual([])
  })

  test("dismiss takes the proposal away and logs it; the north is untouched", () => {
    const dismissed = dismissedState(dayOf({ proposals: [proposalOf()] }), "p-1", at("10:45"))
    expect(dismissed.proposals).toEqual([])
    expect(dismissed.norths).toEqual([])
    expect(dismissed.log.at(-1)).toEqual({ at: at("10:45"), what: "north proposal dismissed · Tend · Tidy notes into the intake flow.", refers: { kind: "none", id: "" } })
  })

  test("a proposal no longer standing is refused with the reason", () => {
    expect(() => agreedProposalState(dayOf(), "p-9", "", at("10:45"))).toThrow("That proposal is no longer standing.")
    expect(() => dismissedState(dayOf(), "p-9", at("10:45"))).toThrow("That proposal is no longer standing.")
  })
})

describe("the ticket a proposal suggests is filed only on Brian's press", () => {
  const SUGGESTED = proposalOf({ ticket: { title: "Fold the intake notes into the flow", filing: "suggested", note: "" } })

  test("approving the goal leaves its ticket suggestion on Day until Brian files or dismisses it", () => {
    const approved = agreedProposalState(dayOf({ proposals: [SUGGESTED] }), "p-1", "", at("10:45"))
    expect(approved.norths).toHaveLength(1)
    expect(approved.proposals).toEqual([{ ...SUGGESTED, approvedAt: at("10:45") }])
    expect(decodeState(JSON.parse(JSON.stringify(encodeState(approved)))).proposals).toEqual(approved.proposals)
    const asked = ticketAskedState(approved, "p-1", at("10:46"))
    expect(asked.state.proposals[0]!.ticket.filing).toBe("asked")
    const filed = ticketsFiledState(asked.state, new Map([["file-p-1", { state: "settled", result: { item: { kind: "ticket", id: "t-12", key: "ONE-12", title: SUGGESTED.ticket.title, isDone: false, url: "", repository: "" }, source: "Tracker · ONE" }, at: "2026-09-21T13:47:00.000Z" }]]), at("10:47"))
    expect(filed.proposals).toEqual([])
    expect(dismissedState(approved, "p-1", at("10:48")).proposals).toEqual([])
    expect(() => dismissedState(asked.state, "p-1", at("10:48"))).toThrow("The ticket is being filed; wait for Backlog's answer before dismissing it.")
  })

  test("the press describes one file-ticket request with the suggested words, and the ticket says it is filing", () => {
    const asked = ticketAskedState(dayOf({ proposals: [SUGGESTED] }), "p-1", at("10:45"))
    expect(asked.request).toEqual({ id: "file-p-1", kind: FILE_TICKET, input: { title: "Fold the intake notes into the flow" } })
    expect(asked.state.proposals[0]!.ticket).toEqual({ title: "Fold the intake notes into the flow", filing: "asked", note: "" })
    expect(asked.state.log.at(-1)!.what).toBe("filing as a ticket · Fold the intake notes into the flow")
  })

  test("a proposal that suggests no ticket, or whose ticket is already asked for, is refused", () => {
    expect(() => ticketAskedState(dayOf({ proposals: [proposalOf()] }), "p-1", at("10:45"))).toThrow("This proposal suggests no ticket.")
    expect(() => ticketAskedState(dayOf({ proposals: [{ ...SUGGESTED, ticket: { ...SUGGESTED.ticket, filing: "asked" } }] }), "p-1", at("10:45"))).toThrow("The ticket is already asked for.")
  })

  test("the publisher's answer, read on the tick, marks the ticket filed with its key, or refused with the reason", () => {
    const asked = ticketAskedState(dayOf({ proposals: [SUGGESTED] }), "p-1", at("10:45")).state
    expect(ticketsFiledState(asked, new Map(), at("10:46"))).toEqual(asked)
    const outcomes: Asked = new Map([["file-p-1", { state: "settled", result: { item: { kind: "ticket", id: "t-12", key: "ONE-12", title: "Fold the intake notes into the flow", isDone: false, url: "", repository: "" }, source: "Tracker · ONE" }, at: "2026-09-21T13:47:00.000Z" }]])
    const filed = ticketsFiledState(asked, outcomes, at("10:47"))
    expect(filed.proposals[0]!.ticket).toEqual({ title: "Fold the intake notes into the flow", filing: "filed", note: "ONE-12" })
    expect(filed.log.at(-1)!.what).toBe("filed as a ticket · Fold the intake notes into the flow · ONE-12")
  })

  test("a refusal keeps the words and says why", () => {
    const asked = ticketAskedState(dayOf({ proposals: [SUGGESTED] }), "p-1", at("10:45")).state
    const outcomes: Asked = new Map([["file-p-1", { state: "refused", refusal: "The source is down.", at: "2026-09-21T13:47:00.000Z" }]])
    expect(ticketsFiledState(asked, outcomes, at("10:47")).proposals[0]!.ticket).toEqual({ title: "Fold the intake notes into the flow", filing: "refused", note: "The source is down." })
  })
})

test("a proposal reads back as it was written, its instant a UTC string on disk", () => {
  const proposal = proposalOf({ ticket: { title: "Fold the notes", filing: "filed", note: "ONE-12" } })
  const written = encodeProposal(proposal)
  expect(written.at).toBe("2026-09-21T13:40:00.000Z")
  expect(decodeProposal(JSON.parse(JSON.stringify(written)))).toEqual(proposal)
  expect(() => decodeProposal({ ...written, line: "" })).toThrow("A north proposal in day.json is not one: an id, a scope, one line, who proposed it from which block, a UTC instant and the ticket it suggests.")
})
