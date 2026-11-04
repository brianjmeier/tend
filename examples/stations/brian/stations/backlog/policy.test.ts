import { describe, expect, test } from "bun:test"

import { complete, emptyLedger, reopen, type Ledger } from "./lib/rules-engine"
import { captureAssignment } from "./lib/lanes/bridge"
import { EMPTY_MEMORY, type Subject } from "./memory"
import { assignmentFor, evaluateWork } from "./policy"

const ticket = (text: string): Subject => ({
  ticket: { id: "THE-1", title: "One ticket", body: text, text, url: null, project: null, parent: null, priority: "none", status: "inProgress", state: "In progress", cycle: null, estimate: null, labels: [], blockedBy: [], sortOrder: 0, assignee: "me", updatedAt: "2026-09-15T10:00:00Z", isGone: false, duplicateOf: null },
  memory: { ...EMPTY_MEMORY, mode: "on" },
})

const satisfied = (subject: Subject, lane: "spec" | "start", ledger: Ledger) => {
  const location = assignmentFor(subject, lane, ledger, "me")!
  const started = captureAssignment(ledger, location)
  return complete(started.engine, { route: location.route, assignmentId: started.assignment.id, scope: location.scope })
}

describe("Backlog policy over durable tickets", () => {
  test("spec and start credits outlive body, status, and comment changes", () => {
    const before = ticket("Initial scope")
    const spec = satisfied(before, "spec", emptyLedger())
    const changed: Subject = { ...before, ticket: { ...before.ticket, body: "Revised scope", text: "Revised scope\n\nA comment", status: "inReview", comments: [{ id: "comment-1", body: "A comment", at: "2026-09-15T10:05:00Z" }] } }
    expect(evaluateWork(changed, "spec", spec, "me")).toMatchObject({ outstanding: [], satisfied: [{ id: "spec:THE-1" }], decision: { kind: "idle" } })

    const started = changed
    const start = satisfied(started, "start", spec)
    expect(evaluateWork({ ...started, ticket: changed.ticket }, "start", start, "me")).toMatchObject({ outstanding: [], satisfied: [{ id: "start:THE-1" }], decision: { kind: "idle" } })
    const delegated: Subject = { ...started, memory: { ...started.memory, pressed: true, pressedFor: "start", pending: null } }
    expect(evaluateWork(delegated, "start", start, "me")).toMatchObject({ outstanding: [], satisfied: [{ id: "start:THE-1" }] })
  })

  test("explicit re-spec retains the old receipt and owes exactly its new generation", () => {
    const subject = ticket("Scope")
    const old = satisfied(subject, "spec", emptyLedger())
    const reopened = reopen(old, "backlog:spec:THE-1")
    const evaluation = evaluateWork(subject, "spec", reopened, "me")
    expect(reopened.receipts).toHaveLength(1)
    expect(evaluation).toMatchObject({ generation: 1, outstanding: [{ id: "spec:THE-1" }], satisfied: [], decision: { kind: "start" } })
    const started = captureAssignment(reopened, assignmentFor(subject, "spec", reopened, "me")!)
    const completed = complete(started.engine, { route: started.assignment.route, assignmentId: started.assignment.id, scope: started.assignment.scope })
    expect(completed.receipts).toHaveLength(2)
    expect(evaluateWork(subject, "spec", completed, "me")).toMatchObject({ outstanding: [], satisfied: [{ id: "spec:THE-1" }] })
  })

  test("builder unclear reopens durable Start only explicitly, retaining its previous delegation credit", () => {
    const subject = ticket("Scope")
    const previous = satisfied(subject, "start", satisfied(subject, "spec", emptyLedger()))
    const edited: Subject = { ...subject, ticket: { ...subject.ticket, body: "Edited", text: "One ticket\n\nEdited", status: "inReview" } }
    expect(evaluateWork(edited, "start", previous, "me")).toMatchObject({ outstanding: [], satisfied: [{ id: "start:THE-1" }] })
    const reopened = reopen(previous, "backlog:start:THE-1")
    expect(reopened.receipts).toHaveLength(2)
    expect(evaluateWork(edited, "start", reopened, "me")).toMatchObject({ generation: 1, outstanding: [{ id: "start:THE-1" }], satisfied: [], decision: { kind: "start" } })
    const pressed: Subject = { ...edited, memory: { ...edited.memory, pressed: true, pressedFor: "start", pending: "start" } }
    expect(evaluateWork(pressed, "start", reopened, "me")).toMatchObject({ outstanding: [{ id: "start:THE-1" }] })
  })

})
