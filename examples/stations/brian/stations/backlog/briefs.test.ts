
import { describe, expect, test } from "bun:test"

import { requestTestKit } from "tend/testing"

import { BUILD_BRIEF_MAX_BYTES, buildBrief, specBrief } from "./briefs"
import { LANDING_JUDGMENT } from "./lib/landing-judgment"
import { projectPeerGuidance } from "./lib/projects/peer-guidance"
import { R16_DRIVES_WORK } from "../../testing/r16-fence"
import { EMPTY_MEMORY, type Mode, type Subject } from "./memory"
import type { Said } from "./lib/lanes/lane"
import type { Settings } from "./settings"
import type { Ticket } from "./sources/contract"

const SETTINGS: Settings = { me: "me", capacity: 5, statePath: "backlog.json", branch: "brian", team: "THE", workspaceRepo: "monorepo", productChannel: "product" }

const ticket = (given: Partial<Ticket> & { id: string }): Ticket => ({
  title: `Ticket ${given.id}`, body: "", text: "", url: null, project: null, parent: null, priority: "none", status: "inProgress", state: "In Progress", cycle: null, blockedBy: [], sortOrder: 0, assignee: "me", updatedAt: "2026-09-15T09:00:00Z", isGone: false,
  ...given,
})
const subject = (given: Partial<Ticket> & { id: string }, mode: Mode, instruction: Said | null = null): Subject => ({ ticket: ticket(given), memory: { ...EMPTY_MEMORY, mode, instruction } })
const buildGoal = (...brief: Parameters<typeof buildBrief>): string => buildBrief(...brief).goal

const HOLDS = ["It reaches someone.", "It is bigger than the ask.", "You disagree.", "The evidence is thin.", "CI has not finished.", "It is the first time.", "A question is open."]

describe("the landing judgment", () => {
  test("lands by default, names the seven holds, asks for shared memory first, and wants the specific fact as the why", () => {
    expect(LANDING_JUDGMENT).toContain("Land by default. Hold when any of these is true, and name which:")
    for (const hold of HOLDS) expect(LANDING_JUDGMENT).toContain(`- ${hold}`)
    expect(LANDING_JUDGMENT).toContain("recall shared memory for this repo, this ticket and — on a review — this reviewer, if shared memory is available")
    expect(LANDING_JUDGMENT).toContain("file the report with `land` and a one-sentence `why`")
    expect(LANDING_JUDGMENT).toContain('not "risky" but "touches the deadline migration"')
  })
})

describe("the spec brief", () => {
  test("names the ticket, the verbs, whom to ask and how, the channel behind its permission, and the report", () => {
    const brief = specBrief(subject({ id: "THE-1", title: "Emit Deadline events", body: "When a deadline lands…" }, "on"), SETTINGS, "42")
    expect(brief).toContain("Spec ticket THE-1: Emit Deadline events.")
    expect(brief).toContain('assignmentId: "42"')
    expect(brief).toContain("When a deadline lands…")
    for (const verb of ["actions.backlog.read", "actions.backlog.search", "actions.backlog.split", "actions.backlog.update", "actions.backlog.comment", "actions.backlog.ask", "actions.backlog.report"]) expect(brief).toContain(verb)
    expect(brief).toContain('to: {kind: "you"}')
    expect(brief).toContain('to: {kind: "ticket", id: "THE-1"}')
    expect(brief).toContain("#product")
    expect(brief).toContain("asks a person's permission")
    expect(brief).toContain('to: {kind: "slack", channel: "#product", thread}')
    expect(brief).toContain("report `failed` with the reason rather than skipping the thread")
    expect(brief).toContain("Never write code")
    expect(brief).toContain("kind `spec` with `body`, `land` and `why`")
    expect(brief).not.toContain("findings")
  })

  test("every ask is told to name the ticket it is about, so the row says Asks you whatever the session wears", () => {
    const brief = specBrief(subject({ id: "THE-1" }, "on"), SETTINGS, "42")
    expect(brief).toContain('`actions.backlog.ask` with `about: {kind: "ticket", id: "THE-1"}` on every ask')
  })

  test("the brief carries the landing judgment, switch on or pressed alike, and says what landing and holding is for a spec: a comment on the ticket, or a draft for a person to post", () => {
    for (const mode of ["on", "off"] as const) {
      const brief = specBrief(subject({ id: "THE-1" }, mode), SETTINGS, "42")
      expect(brief).toContain(LANDING_JUDGMENT)
      expect(brief).toContain("Landing here is the spec being commented on the ticket as you filed it: file `spec` with `land: true`.")
      expect(brief).toContain("Holding is filing `spec` with `land: false`")
    }
  })

  test("every write on the way lands at once unless the worker gives `hold` with its why", () => {
    const brief = specBrief(subject({ id: "THE-1" }, "on"), SETTINGS, "42")
    expect(brief).toContain("`actions.backlog.comment`, `create`, `split` and `update` land on the ticket at once unless you give `hold` — one specific sentence why")
  })

  test("the person's own words are not the station's brief; words somebody else left (the builder's questions) ride at its end; the channel is spelled with one hash however it was set", () => {
    const brief = specBrief(subject({ id: "THE-1" }, "on", { text: "Prefer the existing queue.", by: "user" }), { ...SETTINGS, productChannel: "#product-eng" }, "42")
    expect(brief).not.toContain("Prefer the existing queue.")
    expect(brief).toContain("#product-eng")
    expect(brief).not.toContain("##product-eng")
    const questions = specBrief(subject({ id: "THE-1" }, "on", { text: "The builder sent the ticket back to Spec with questions:\n- which queue?", by: "station" }), SETTINGS, "42")
    expect(questions.endsWith("\nThe builder sent the ticket back to Spec with questions:\n- which queue?")).toBe(true)
  })
})

describe("the build brief", () => {
  test("names the plan, the branch, unclear and ask, to-prs and done, and the merge's update", () => {
    const brief = buildGoal(subject({ id: "THE-4335", title: "Accept net-new Deadline notifications" }, "on"), SETTINGS, "42")
    expect(brief).toContain("Build ticket THE-4335: Accept net-new Deadline notifications.")
    expect(brief).toContain('assignmentId: "42"')
    expect(brief).toContain("last spec comment")
    expect(brief).toContain("kind `unclear` and concrete `questions`")
    expect(brief).toContain('to: {kind: "ticket", id: "THE-4335"}')
    expect(brief).toContain("brian/the-4335")
    expect(brief).toContain("actions.workers.to-prs {pr}")
    expect(brief).toContain("opening the pull request as a draft: open it with `gh pr create --draft`")
    expect(brief).toContain("PRs marks the draft ready as it adopts the handoff — never `gh pr ready`, never mark it ready yourself.")
    expect(brief).toContain("you then open it as a draft, hand it over and file `done`")
    expect(brief).toContain("file `done` with `summary`, `pr` and `why`")
    expect(brief).toContain('`actions.backlog.update` the ticket with `{status: "done"}`')
    expect(brief).toContain("- kind `done` with `summary`, `pr` and `why` once the pull request is open;")
    expect(brief).toContain("- kind `ready` with `summary`, `branch` and `why` when you held it")
    expect(brief).toContain("- kind `nothing` with `reason`")
    expect(brief).toContain("- kind `failed` with `reason`")
  })

  test("its one ask names the ticket it is about, beside whom it asks", () => {
    const brief = buildGoal(subject({ id: "THE-4335" }, "on"), SETTINGS, "42")
    expect(brief).toContain('`actions.backlog.ask` with `about: {kind: "ticket", id: "THE-4335"}` and `to: {kind: "you"}`')
  })

  test("the brief carries the landing judgment, switch on or pressed alike, and says what landing and holding is for a build: the pull request opened, or the branch pushed and held until a person says Open the pull request", () => {
    for (const mode of ["on", "off"] as const) {
      const brief = buildGoal(subject({ id: "THE-1" }, mode), SETTINGS, "42")
      expect(brief).toContain(LANDING_JUDGMENT)
      expect(brief).toContain("Landing here is opening the pull request")
      expect(brief).toContain("Holding is pushing the branch without opening the pull request: file `ready` with `summary`, `branch` and `why`")
      expect(brief).toContain("tells you `Open the pull request.`")
    }
  })
})

describe("a build brief rides a delegate request, whose input is at most 16 KiB", () => {
  const delegated = async (brief: string) => {
    const kit = requestTestKit({ stations: ["backlog", "workers"] })
    await kit.handle("backlog").open({
      to: "workers", kind: "delegate",
      input: { role: "frontline", goal: brief, refs: [{ kind: "ticket", id: "THE-9", url: "https://linear.app/the/issue/THE-9", target: { station: "backlog", desk: "THE-9" } }], workspace: { mode: "isolated", repository: "monorepo", branch: "main" } },
    })
    return (kit.props("workers").requests[0]!.input as { goal: string }).goal
  }
  const LONG_BODY = Array.from({ length: 900 }, (_, index) => `Step ${index}: "keep" the ✓ deadline\n`).join("")

  test("a short ticket's brief carries its body whole", () => {
    const brief = buildGoal(subject({ id: "THE-9", body: "When a deadline lands, emit one event." }, "on"), SETTINGS, "42")
    expect(brief).toContain("\nWhen a deadline lands, emit one event.\n")
    expect(brief).not.toContain("runs on past what a brief can carry")
  })

  test("a long ticket's body is cut where the brief would overflow, saying where the rest is; the delegation is taken and the brief still ends with its report", async () => {
    expect(new TextEncoder().encode(JSON.stringify(LONG_BODY)).length).toBeGreaterThan(16 * 1024)
    const brief = buildGoal(subject({ id: "THE-9", body: LONG_BODY }, "on"), SETTINGS, "42")
    expect(new TextEncoder().encode(JSON.stringify(brief)).length).toBeLessThanOrEqual(BUILD_BRIEF_MAX_BYTES)
    expect(brief).toContain("\nStep 0: \"keep\" the ✓ deadline\n")
    expect(brief).not.toContain("Step 899:")
    expect(brief).toContain("The ticket's body runs on past what a brief can carry: read it whole with `actions.backlog.read`.")
    expect(brief).toContain("- kind `failed` with `reason` when you could not finish.")
    expect(await delegated(brief)).toBe(brief)
  })

  test("words somebody else left for the builder, too long even without the body, are cut last, saying so; the delegation is still taken", async () => {
    const words = "Prefer the existing queue. ".repeat(900)
    const brief = buildGoal(subject({ id: "THE-9", body: LONG_BODY }, "on", { text: words, by: "station" }), SETTINGS, "42")
    expect(new TextEncoder().encode(JSON.stringify(brief)).length).toBeLessThanOrEqual(BUILD_BRIEF_MAX_BYTES)
    expect(brief).not.toContain("Step 0:")
    expect(brief).toContain("The ticket's body runs on past what a brief can carry")
    expect(brief).toContain("\nPrefer the existing queue. Prefer")
    expect(brief).toContain("(These words ran past what a brief can carry and were cut here.)")
    expect(await delegated(brief)).toBe(brief)
  })

  test("the person's own words leave the brief and ride beside it, to be said as their own turn; together they fit, cut last as before", async () => {
    const short = buildBrief(subject({ id: "THE-9", body: "When a deadline lands, emit one event." }, "on", { text: "Start on the decoder first.", by: "user" }), SETTINGS, "42")
    expect(short.goal).not.toContain("Start on the decoder first.")
    expect(short.instruction).toBe("Start on the decoder first.")
    const long = buildBrief(subject({ id: "THE-9", body: LONG_BODY }, "on", { text: "Prefer the existing queue. ".repeat(900), by: "user" }), SETTINGS, "42")
    expect(long.goal).not.toContain("Prefer the existing queue.")
    expect(long.instruction).toContain("(These words ran past what a brief can carry and were cut here.)")
    expect(new TextEncoder().encode(JSON.stringify(long.goal)).length + new TextEncoder().encode(JSON.stringify(long.instruction)).length).toBeLessThanOrEqual(BUILD_BRIEF_MAX_BYTES)
  })
})

describe("no brief names a person", () => {
  test("a spec worker and a builder read 'a person' or the settings' own name, never one written into the brief", () => {
    for (const brief of [specBrief(subject({ id: "THE-1" }, "on"), SETTINGS, "42"), buildGoal(subject({ id: "THE-1" }, "on"), SETTINGS, "42")]) {
      expect(brief).not.toMatch(/Brian/)
      expect(brief).toContain("when only a person can decide")
    }
  })
})

describe("a lane on a project", () => {
  const DEADLINES = { id: "p1", name: "Deadlines" }

  test("the spec worker and the builder on a ticket of a project are shown its other sessions and the fence; off a project they are not", () => {
    const guidance = projectPeerGuidance("backlog")
    expect(specBrief(subject({ id: "THE-1", project: DEADLINES }, "on"), SETTINGS, "42")).toContain(guidance)
    expect(buildGoal(subject({ id: "THE-1", project: DEADLINES }, "on"), SETTINGS, "42")).toContain(guidance)
    expect(specBrief(subject({ id: "THE-1" }, "on"), SETTINGS, "42")).not.toContain("## Your project's other sessions")
    expect(buildGoal(subject({ id: "THE-1" }, "on"), SETTINGS, "42")).not.toContain("## Your project's other sessions")
  })

  test("R16: neither brief, whole, chains a ticket after this one or frames the project as owed", () => {
    expect(specBrief(subject({ id: "THE-1", project: DEADLINES }, "on"), SETTINGS, "42")).not.toMatch(R16_DRIVES_WORK)
    expect(buildGoal(subject({ id: "THE-1", project: DEADLINES }, "on"), SETTINGS, "42")).not.toMatch(R16_DRIVES_WORK)
  })
})
