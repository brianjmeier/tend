/**
 * What a spec worker and a builder are told when they start: the verbs by
 * name, whom to ask and how, the Slack channel and its permission, the leash
 * their lane's mode puts on them, and the report as the completion boundary.
 */

import { describe, expect, test } from "bun:test"

import { buildBrief, specBrief } from "./briefs"
import { EMPTY_MEMORY, type Mode, type Subject } from "./memory"
import type { Settings } from "./settings"
import type { Ticket } from "./sources/contract"

const SETTINGS: Settings = { me: "me", capacity: 5, statePath: "backlog.json", branch: "brian", team: "THE", workspaceRepo: "monorepo", productChannel: "product" }

const ticket = (given: Partial<Ticket> & { id: string }): Ticket => ({
  title: `Ticket ${given.id}`, body: "", text: "", url: null, project: null, parent: null, priority: "none", status: "inProgress", state: "In Progress", cycle: null, blockedBy: [], assignee: "me", updatedAt: "2026-09-15T09:00:00Z", isGone: false,
  ...given,
})
const subject = (given: Partial<Ticket> & { id: string }, mode: Mode, instruction: string | null = null): Subject => ({ ticket: ticket(given), memory: { ...EMPTY_MEMORY, mode, instruction } })

describe("the spec brief", () => {
  test("names the ticket, the verbs, whom to ask and how, the channel behind its permission, and the report", () => {
    const brief = specBrief(subject({ id: "THE-1", title: "Emit Deadline events", body: "When a deadline lands…" }, "ask"), SETTINGS)
    expect(brief).toContain("Spec ticket THE-1: Emit Deadline events.")
    expect(brief).toContain("When a deadline lands…")
    for (const verb of ["actions.backlog.read", "actions.backlog.search", "actions.backlog.split", "actions.backlog.update", "actions.backlog.comment", "actions.backlog.ask", "actions.backlog.report"]) expect(brief).toContain(verb)
    expect(brief).toContain('to: {kind: "you"}')
    expect(brief).toContain('to: {kind: "ticket", id: "THE-1"}')
    expect(brief).toContain("#product")
    expect(brief).toContain("asks Brian's permission")
    expect(brief).toContain('to: {kind: "slack", channel: "#product", thread}')
    expect(brief).toContain("report `failed` with the reason rather than skipping the thread")
    expect(brief).toContain("Never write code")
    expect(brief).toContain("kind `spec` with `body`")
    expect(brief).not.toContain("findings")
  })

  test("every ask is told to name the ticket it is about, so the row says Asks you whatever the session wears", () => {
    const brief = specBrief(subject({ id: "THE-1" }, "ask"), SETTINGS)
    expect(brief).toContain('`actions.backlog.ask` with `about: {kind: "ticket", id: "THE-1"}` on every ask')
  })

  test("the leash is the lane's mode: under auto the spec lands as filed, under ask or a press it waits as a proposal", () => {
    expect(specBrief(subject({ id: "THE-1" }, "auto"), SETTINGS)).toContain("goes onto the ticket as filed")
    expect(specBrief(subject({ id: "THE-1" }, "ask"), SETTINGS)).toContain("waits for Brian on the desk as a proposal")
    expect(specBrief(subject({ id: "THE-1" }, "off"), SETTINGS)).toContain("waits for Brian on the desk as a proposal")
  })

  test("Brian's words ride at the end, and the channel is spelled with one hash however it was set", () => {
    const brief = specBrief(subject({ id: "THE-1" }, "ask", "Prefer the existing queue."), { ...SETTINGS, productChannel: "#product-eng" })
    expect(brief.endsWith("\nPrefer the existing queue.")).toBe(true)
    expect(brief).toContain("#product-eng")
    expect(brief).not.toContain("##product-eng")
  })
})

describe("the build brief", () => {
  test("names the plan, the branch, unclear and ask, babysit and done, and the merge's update", () => {
    const brief = buildBrief(subject({ id: "THE-4335", title: "Accept net-new Deadline notifications" }, "auto"), SETTINGS)
    expect(brief).toContain("Build ticket THE-4335: Accept net-new Deadline notifications.")
    expect(brief).toContain("last spec comment")
    expect(brief).toContain("kind `unclear` and concrete `questions`")
    expect(brief).toContain('to: {kind: "ticket", id: "THE-4335"}')
    expect(brief).toContain("brian/the-4335")
    expect(brief).toContain("actions.workers.babysit {pr}")
    expect(brief).toContain("kind `done`, `summary` and `pr`")
    expect(brief).toContain('`actions.backlog.update` the ticket with `{status: "done"}`')
    expect(brief).toContain("- kind `nothing` with `reason`")
    expect(brief).toContain("- kind `failed` with `reason`")
  })

  test("its one ask names the ticket it is about, beside whom it asks", () => {
    const brief = buildBrief(subject({ id: "THE-4335" }, "auto"), SETTINGS)
    expect(brief).toContain('`actions.backlog.ask` with `about: {kind: "ticket", id: "THE-4335"}` and `to: {kind: "you"}`')
  })

  test("the leash follows the start lane's mode", () => {
    expect(buildBrief(subject({ id: "THE-1" }, "auto"), SETTINGS)).toContain("lands on Linear at once")
    expect(buildBrief(subject({ id: "THE-1" }, "ask"), SETTINGS)).toContain("waits for Brian on the desk as a proposal")
  })
})
