import { describe, expect, test } from "bun:test"

import { createGoal } from "./goal"
import {
  approveGoalProposal, askGoalTicket, askSuggestedGoalTicket, decodeGoalProposal, dismissGoalProposal,
  encodeGoalProposal, hearGoalTicketAnswers, proposeGoal, settleGoalTicket, type GoalProposalState,
} from "./goal-proposal"
import { EMPTY_STATE } from "./memory"

const at = (time: string): number => Date.parse(`2026-09-21T${time}:00Z`)
const block = (id: string) => ({ id, name: { kind: "text" as const, line: id, isResolving: false }, start: at("12:00"), end: at("13:00"), reason: "", repository: "tend" })
const seats = [{ sessionId: "worker-one", slot: "slot-one", requestId: "start-one" }]
const state = (): GoalProposalState => ({
  ...EMPTY_STATE, goalProposals: [], blocks: [block("work"), block("other")],
  starts: [{ state: "accepted", requestId: "start-one", slot: "slot-one", block: "work", at: at("09:00") }],
})

describe("Worker Goal proposals", () => {
  test("a new Goal proposal records the authenticated Worker and its stamped block, without changing a Goal", () => {
    const proposed = proposeGoal(state(), "worker-one", seats, { id: "proposal-one", intent: { kind: "new", line: "Make Day useful", repository: "tend" }, ticket: "Create a Day ticket" }, at("10:00"))
    expect(proposed.goals).toEqual([])
    expect(proposed.goalProposals[0]).toMatchObject({
      id: "proposal-one", status: "pending", source: { worker: "worker-one", slot: "slot-one", requestId: "start-one", block: "work" },
      intent: { kind: "new", line: "Make Day useful", repository: "tend" }, ticket: { title: "Create a Day ticket", filing: "suggested" },
    })
    expect(() => proposeGoal(state(), "other-worker", seats, { id: "p", intent: { kind: "new", line: "Anything" } }, at("10:00"))).toThrow("Not on today's roster.")
  })

  test("an active Worker can propose after its start moves from accepted to started", () => {
    const accepted = state()
    const started: GoalProposalState = {
      ...accepted,
      starts: [{ state: "started", requestId: "start-one", slot: "slot-one", block: "work", sessionId: "worker-one", via: "delegate", at: at("09:01") }],
    }
    const proposed = proposeGoal(started, "worker-one", seats, { id: "proposal-after-start", intent: { kind: "new", line: "Make Day useful" } }, at("10:00"))
    expect(proposed.goalProposals[0]?.source).toEqual({ worker: "worker-one", slot: "slot-one", requestId: "start-one", block: "work" })
  })

  test("approval explicitly chooses a new Goal and whether the source block attaches; other blocks are untouched", () => {
    const initial = state()
    const proposed = proposeGoal(initial, "worker-one", seats, { id: "proposal-one", intent: { kind: "new", line: "Make Day useful" } }, at("10:00"))
    expect(() => approveGoalProposal(proposed, "proposal-one", { target: { kind: "new", id: "g-one" } } as never, at("10:05"))).toThrow("Approval must say whether to attach the source block.")
    const unattached = approveGoalProposal(proposed, "proposal-one", { target: { kind: "new", id: "g-one" }, attachToBlock: false }, at("10:05"))
    expect(unattached.blocks).toBe(proposed.blocks)
    expect(unattached.goals[0]).toMatchObject({ id: "g-one", line: "Make Day useful", revision: 1, history: [{ proposedBy: "worker-one" }] })
    expect(unattached.goalProposals).toEqual([])

    const attached = approveGoalProposal(proposed, "proposal-one", { target: { kind: "new", id: "g-one" }, attachToBlock: true }, at("10:05"))
    expect(attached.blocks.map((each) => each.goalId)).toEqual(["g-one", undefined])
    expect(attached.blocks[1]).toBe(proposed.blocks[1])
  })

  test("an existing Goal can be proposed for attachment or revision, with an explicit target revision check", () => {
    const initial = { ...state(), goals: createGoal([], { id: "g-existing", line: "Old Goal", at: at("09:00") }) }
    const proposed = proposeGoal(initial, "worker-one", seats, { id: "proposal-two", intent: { kind: "existing", goalId: "g-existing", line: "Better Goal" } }, at("10:00"))
    expect(proposed.goalProposals[0]?.intent).toEqual({ kind: "existing", goalId: "g-existing", basedOnRevision: 1, line: "Better Goal" })
    expect(() => approveGoalProposal(proposed, "proposal-two", { target: { kind: "existing", id: "g-existing", expectedRevision: 2 }, attachToBlock: true }, at("10:05"))).toThrow("Goal g-existing changed since this approval was prepared.")
    const approved = approveGoalProposal(proposed, "proposal-two", { target: { kind: "existing", id: "g-existing", expectedRevision: 1 }, attachToBlock: false }, at("10:05"))
    expect(approved.goals[0]).toMatchObject({ line: "Better Goal", revision: 2, history: [{ line: "Old Goal" }, { line: "Better Goal", proposedBy: "worker-one" }] })
    expect(approved.blocks).toBe(proposed.blocks)

    const attachment = proposeGoal(initial, "worker-one", seats, { id: "proposal-three", intent: { kind: "existing", goalId: "g-existing" } }, at("10:00"))
    const linked = approveGoalProposal(attachment, "proposal-three", { target: { kind: "existing", id: "g-existing", expectedRevision: 1 }, attachToBlock: true }, at("10:05"))
    expect(linked.goals).toEqual(initial.goals)
    expect(linked.blocks.map((each) => each.goalId)).toEqual(["g-existing", undefined])
  })

  test("Brian can redirect a new-Goal suggestion to an existing Goal and edit its line", () => {
    const initial = { ...state(), goals: createGoal([], { id: "g-existing", line: "Old Goal", at: at("09:00") }) }
    const proposed = proposeGoal(initial, "worker-one", seats, { id: "proposal-redirect", intent: { kind: "new", line: "Worker's draft" } }, at("10:00"))
    const approved = approveGoalProposal(proposed, "proposal-redirect", {
      target: { kind: "existing", id: "g-existing", expectedRevision: 1 }, attachToBlock: true, editedLine: "Brian's agreed Goal",
    }, at("10:05"))
    expect(approved.goals).toHaveLength(1)
    expect(approved.goals[0]).toMatchObject({ id: "g-existing", line: "Brian's agreed Goal", revision: 2 })
    expect(approved.blocks.map((each) => each.goalId)).toEqual(["g-existing", undefined])
    const attachedWithoutRevision = approveGoalProposal(proposed, "proposal-redirect", {
      target: { kind: "existing", id: "g-existing", expectedRevision: 1 }, attachToBlock: true,
    }, at("10:05"))
    expect(attachedWithoutRevision.goals).toEqual(initial.goals)
    expect(attachedWithoutRevision.blocks[0]?.goalId).toBe("g-existing")
    expect(() => approveGoalProposal(proposed, "proposal-redirect", { attachToBlock: true } as never, at("10:05"))).toThrow("Approval must choose a Goal target.")
  })

  test("an approved ticket suggestion stays durable and actionable until filing or dismissal", () => {
    const proposed = proposeGoal(state(), "worker-one", seats, { id: "proposal-ticket", intent: { kind: "new", line: "Build it" }, ticket: "Create a ticket" }, at("10:00"))
    const approved = approveGoalProposal(proposed, "proposal-ticket", { target: { kind: "new", id: "g-one" }, attachToBlock: false }, at("10:05"))
    expect(approved.goalProposals[0]).toMatchObject({ status: "approved", approvedGoalId: "g-one", ticket: { title: "Create a ticket", filing: "suggested" } })
    const asked = askGoalTicket(approved, "proposal-ticket")
    expect(asked.request).toEqual({ id: "goal-ticket-proposal-ticket-1", proposalId: "proposal-ticket", title: "Create a ticket" })
    expect(asked.state.goalProposals[0]?.ticket?.filing).toBe("asked")
    expect(() => dismissGoalProposal(asked.state, "proposal-ticket")).toThrow("The ticket is being filed")
    const refused = settleGoalTicket(asked.state, "proposal-ticket", { kind: "refused", reason: "Backlog unavailable" })
    expect(refused.goalProposals[0]?.ticket).toMatchObject({ filing: "suggested", note: "Backlog unavailable", attempts: 1 })
    expect(askGoalTicket(refused, "proposal-ticket").request.id).toBe("goal-ticket-proposal-ticket-2")
    expect(settleGoalTicket(asked.state, "proposal-ticket", { kind: "filed", key: "THE-100" }).goalProposals).toEqual([])
    expect(dismissGoalProposal(approved, "proposal-ticket").goalProposals).toEqual([])
  })

  test("an answered ticket filing leaves the approved suggestion on refusal and clears it on success", () => {
    const proposed = proposeGoal(state(), "worker-one", seats, { id: "proposal-ticket", intent: { kind: "new", line: "Make Day useful" }, ticket: "A Day ticket" }, at("10:00"))
    const approved = approveGoalProposal(proposed, "proposal-ticket", { target: { kind: "new", id: "goal-one" }, attachToBlock: false }, at("10:05"))
    const asked = askGoalTicket(approved, "proposal-ticket")
    const refused = hearGoalTicketAnswers(asked.state, new Map([[asked.request.id, { state: "refused", refusal: "Backlog unavailable", at: "2026-09-21T10:06:00Z" }]]), at("10:06"))
    expect(refused.goalProposals[0]).toMatchObject({ status: "approved", ticket: { filing: "suggested", note: "Backlog unavailable", attempts: 1 } })
    expect(refused.log.at(-1)?.what).toContain("not filed")
    const retry = askGoalTicket(refused, "proposal-ticket")
    const filed = hearGoalTicketAnswers(retry.state, new Map([[retry.request.id, { state: "settled", result: { item: { kind: "ticket", id: "ticket-one", key: "TEND-1", title: "A Day ticket", isDone: false, url: "", repository: "" }, source: "Backlog" }, at: "2026-09-21T10:07:00Z" }]]), at("10:07"))
    expect(filed.goalProposals).toEqual([])
    expect(filed.log.at(-1)?.what).toContain("TEND-1")
  })

  test("a Worker's double may file the ticket of a Goal suggestion Brian has not decided; the suggestion stays his, without the ticket once filed", () => {
    const proposed = proposeGoal(state(), "worker-one", seats, { id: "proposal-ticket", intent: { kind: "new", line: "Make Day useful" }, ticket: "A Day ticket" }, at("10:00"))
    expect(() => askGoalTicket(proposed, "proposal-ticket")).toThrow("Approve the Goal before filing its suggested ticket.")
    const asked = askSuggestedGoalTicket(proposed, "proposal-ticket")
    expect(asked.request).toEqual({ id: "goal-ticket-proposal-ticket-1", proposalId: "proposal-ticket", title: "A Day ticket" })
    expect(decodeGoalProposal(JSON.parse(JSON.stringify(encodeGoalProposal(asked.state.goalProposals[0]!))))).toEqual(asked.state.goalProposals[0]!)
    expect(() => askSuggestedGoalTicket(asked.state, "proposal-ticket")).toThrow("The ticket is already being filed.")
    const filed = hearGoalTicketAnswers(asked.state, new Map([[asked.request.id, { state: "settled", result: { item: { kind: "ticket", id: "ticket-one", key: "TEND-1", title: "A Day ticket", isDone: false, url: "", repository: "" }, source: "Backlog" }, at: "2026-09-21T10:07:00Z" }]]), at("10:07"))
    expect(filed.goalProposals).toMatchObject([{ id: "proposal-ticket", status: "pending", ticket: null }])
    expect(filed.log.at(-1)?.what).toBe("filed as a ticket · A Day ticket · TEND-1")
    const refused = settleGoalTicket(asked.state, "proposal-ticket", { kind: "refused", reason: "Backlog unavailable" })
    expect(refused.goalProposals[0]).toMatchObject({ status: "pending", ticket: { filing: "suggested", note: "Backlog unavailable" } })
    expect(() => askSuggestedGoalTicket(filed, "proposal-ticket")).toThrow("This Goal suggestion carries no ticket.")
  })

  test("a proposal and its approved ticket round-trip through UTC storage, with malformed records refused", () => {
    const proposed = proposeGoal(state(), "worker-one", seats, { id: "proposal-one", intent: { kind: "new", line: "Make Day useful" }, ticket: "Create a ticket" }, at("10:00"))
    const approved = approveGoalProposal(proposed, "proposal-one", { target: { kind: "new", id: "g-one" }, attachToBlock: true }, at("10:05"))
    for (const record of [proposed.goalProposals[0]!, approved.goalProposals[0]!]) {
      const written = encodeGoalProposal(record)
      expect(decodeGoalProposal(JSON.parse(JSON.stringify(written)))).toEqual(record)
      expect(written.at).toBe("2026-09-21T10:00:00.000Z")
    }
    const written = encodeGoalProposal(approved.goalProposals[0]!)
    expect(() => decodeGoalProposal({ ...written, at: "10:00" })).toThrow("A Goal proposal in day.json is not one")
    expect(() => decodeGoalProposal({ ...written, attachedToBlock: "yes" })).toThrow("A Goal proposal in day.json is not one")
    expect(() => decodeGoalProposal({ ...written, ticket: null })).toThrow("A Goal proposal in day.json is not one")
  })
})
