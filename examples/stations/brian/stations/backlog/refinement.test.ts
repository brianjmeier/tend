/**
 * A refinement prep (DAY-03): Brian scopes it each time, by project (and,
 * where he names them, tickets); each project gets its agent, the meeting a
 * presenting agent; the prep publishes per project what is specced, open,
 * proposed and split; once the meeting ended the presenting agent is due to
 * read it.
 */

import { expect, test } from "bun:test"

import { EMPTY_MEMORY, type Subject } from "./memory"
import type { Stacked } from "./stacks"
import { followUpBrief, FOLLOW_UP_AFTER_MS, followUpDue, isPresenter, isRefinementAgent, prepClauses, preparedWith, presenterBrief, presenterRefs, projectAgentRefs, projectBrief, projectOfAgent, proposalWordOf, refinementGrants, refinementOf, withAgent, withPresenter, withQuestions, type Prep } from "./refinement"
import type { Ticket } from "./sources/contract"

const MEETING = { title: "Sprint Grooming", start: Date.parse("2026-10-02T13:00:00Z"), end: Date.parse("2026-10-02T14:00:00Z") }
const AT = Date.parse("2026-10-01T09:00:00Z")

const subject = (given: Partial<Ticket> & { id: string }, stacked: readonly Stacked[] = [], handledSpec = false): Subject => ({
  ticket: { title: `Ticket ${given.id}`, body: "", text: "", url: null, project: "Deadlines", parent: null, priority: "none", status: "backlog", state: "Backlog", cycle: null, blockedBy: [], assignee: null, updatedAt: "", isGone: false, ...given },
  memory: { ...EMPTY_MEMORY, handled: handledSpec ? { spec: "abc" } : {} },
  stacked,
})
const MEMBERS = [{ id: "u-me", name: "Brian", isMe: true }, { id: "u-alan", name: "Alan", isMe: false }]

test("Brian's start records the projects he chose for that meeting; a second start for the same meeting adds to it, another meeting starts afresh", () => {
  const first = preparedWith(null, { meeting: MEETING, projects: ["Deadlines"] }, AT)
  expect(first).toEqual({ meeting: MEETING, projects: [{ name: "Deadlines", agent: null, tickets: [] }], presenter: null, startedAt: AT, isFollowedUp: false, questions: {} })
  const withAgentOn = withAgent(first, "Deadlines", "s-deadlines")
  const second = preparedWith(withAgentOn, { meeting: MEETING, projects: ["Deadlines", "Billing"], tickets: ["THE-9"] }, AT + 1)
  expect(second.projects).toEqual([{ name: "Deadlines", agent: "s-deadlines", tickets: [] }, { name: "Billing", agent: null, tickets: ["THE-9"] }])
  expect(second.startedAt).toBe(AT)
  const next = preparedWith(second, { meeting: { ...MEETING, start: MEETING.start + 7 * 86_400_000, end: MEETING.end + 7 * 86_400_000 }, projects: ["Billing"] }, AT + 2)
  expect(next.projects).toEqual([{ name: "Billing", agent: null, tickets: [] }])
})

test("the prep lists every open ticket of its projects, whoever holds it and whatever its cycle; no prep adds nothing", () => {
  expect(prepClauses(null)).toEqual([])
  const prep = preparedWith(null, { meeting: MEETING, projects: ["Deadlines", "Billing"] }, AT)
  expect(prepClauses(prep)).toEqual([{ assignee: "anyone", cycle: "any", status: ["triage", "backlog", "prioritized", "inProgress", "inReview"], project: ["Deadlines", "Billing"] }])
})

test("published per project: its agent, its tickets with assignee, spec state, blockers, open questions and every proposal stacked on each, and the summary the meeting reads", () => {
  const prep = withQuestions(withAgent(preparedWith(null, { meeting: MEETING, projects: ["Deadlines"] }, AT), "Deadlines", "s-deadlines"), "THE-2", ["Weekly or daily?", " "])
  const subjects = [
    subject({ id: "THE-1", assignee: "me" }, [], true),
    subject({ id: "THE-2", blockedBy: ["THE-1"], assignee: "u-alan" }, [{ stackId: "p1", kind: "create", tickets: [{ title: "Half", body: "", parent: "THE-2" }], why: "two PRs" }, { stackId: "p2", kind: "update", id: "THE-2", patch: { assignee: "u-me" }, why: "Brian takes it" }]),
    subject({ id: "THE-3" }, [{ stackId: "p3", kind: "update", id: "THE-3", patch: { project: "Billing" }, why: "billing's" }]),
    subject({ id: "THE-4", parent: "THE-1" }),
    subject({ id: "THE-5", project: "Billing" }),
  ]
  const published = refinementOf(prep, subjects, new Set(["s-deadlines"]), AT, MEMBERS)
  expect(published.meeting).toEqual(MEETING)
  expect(published.projects).toEqual([{
    name: "Deadlines",
    agent: { sessionId: "s-deadlines", isAlive: true },
    summary: { specced: 1, speccing: 0, none: 3, open: 1, proposed: 2, split: 1 },
    tickets: [
      { key: "THE-1", title: "Ticket THE-1", assignee: "Brian", spec: "specced", blockedBy: [], questions: [], proposals: [] },
      { key: "THE-2", title: "Ticket THE-2", assignee: "Alan", spec: "none", blockedBy: ["THE-1"], questions: ["Weekly or daily?"], proposals: ["split", "assign"] },
      { key: "THE-3", title: "Ticket THE-3", assignee: "", spec: "none", blockedBy: [], questions: [], proposals: ["move"] },
      { key: "THE-4", title: "Ticket THE-4", assignee: "", spec: "none", blockedBy: [], questions: [], proposals: [] },
    ],
  }])
  expect(refinementOf(null, subjects, new Set(), AT)).toEqual({ publishedAt: AT, meeting: null, presenter: null, isFollowedUp: false, projects: [] })
})

test("a project Brian scoped to some tickets publishes only those; answered questions leave", () => {
  const prep = preparedWith(null, { meeting: MEETING, projects: ["Deadlines"], tickets: ["THE-2"] }, AT)
  expect(refinementOf(prep, [subject({ id: "THE-1" }), subject({ id: "THE-2" })], new Set(), AT).projects[0]!.tickets.map((ticket) => ticket.key)).toEqual(["THE-2"])
  expect(withQuestions(withQuestions(prep, "THE-2", ["Why?"]), "THE-2", []).questions).toEqual({})
})

test("a proposal reads as one word: a spec, a split, a move, a reassignment, an update, a comment", () => {
  expect(proposalWordOf({ kind: "update", id: "THE-1", patch: { assignee: "u-alan" }, why: "" })).toBe("assign")
  expect(proposalWordOf({ kind: "spec", body: "b", land: false, why: "" })).toBe("spec")
  expect(proposalWordOf({ kind: "create", tickets: [{ title: "t", body: "" }], why: "" })).toBe("create")
  expect(proposalWordOf({ kind: "update", id: "THE-1", patch: { cycle: 28 }, why: "" })).toBe("update")
  expect(proposalWordOf({ kind: "comment", id: "THE-1", text: "x", why: "" })).toBe("comment")
})

test("the presenting agent is due to read the meeting half an hour after it ends, once", () => {
  const prep: Prep = withPresenter(preparedWith(null, { meeting: MEETING, projects: ["Deadlines"] }, AT), "s-presenter")
  expect(followUpDue(prep, MEETING.end)).toBeNull()
  expect(followUpDue(prep, MEETING.end + FOLLOW_UP_AFTER_MS)).toEqual({ prep, presenter: "s-presenter" })
  expect(followUpDue({ ...prep, isFollowedUp: true }, MEETING.end + FOLLOW_UP_AFTER_MS)).toBeNull()
  expect(followUpDue({ ...prep, presenter: null }, MEETING.end + FOLLOW_UP_AFTER_MS)).toBeNull()
  expect(followUpDue(null, MEETING.end + FOLLOW_UP_AFTER_MS)).toBeNull()
})

test("each agent wears the prep's ref; its project is found by its session", () => {
  expect(isRefinementAgent({ id: "a", refs: projectAgentRefs("Deadlines") })).toBe(true)
  expect(isPresenter({ id: "a", refs: projectAgentRefs("Deadlines") })).toBe(false)
  expect(isPresenter({ id: "p", refs: presenterRefs() })).toBe(true)
  expect(isRefinementAgent({ id: "w", refs: [{ kind: "ticket", id: "THE-1" }] })).toBe(false)
  const prep = withAgent(preparedWith(null, { meeting: MEETING, projects: ["Deadlines"] }, AT), "Deadlines", "s-deadlines")
  expect(projectOfAgent(prep, "s-deadlines")?.name).toBe("Deadlines")
  expect(projectOfAgent(prep, "s-other")).toBeUndefined()
})

test("the briefs: a project agent specs with Brian and draws its board; the presenter's board is the material; the follow-up reads Fireflies and proposes; only the presenter proposes action points", () => {
  const prep = withAgent(preparedWith(null, { meeting: MEETING, projects: ["Deadlines"] }, AT), "Deadlines", "s-deadlines")
  const project = projectBrief(prep, prep.projects[0]!, { repository: "monorepo", checkout: "/c" }, "backlog")
  expect(project).toContain('Your project is "Deadlines"')
  expect(project).toContain("board.patch")
  expect(project).toContain("waits for the person as a proposal")
  expect(presenterBrief(prep, "backlog")).toContain("Your board is the meeting's material")
  const followUp = followUpBrief(MEETING, "backlog")
  expect(followUp).toContain("Fireflies")
  expect(followUp).toContain("actions.backlog.proposeActionPoints")
  expect(refinementGrants("s-deadlines", "backlog", false)[0]!.operations).not.toContain("actions.backlog.proposeActionPoints")
  expect(refinementGrants("s-presenter", "backlog", true)[0]!.operations).toContain("actions.backlog.proposeActionPoints")
})
