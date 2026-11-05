
import { describe, expect, test } from "bun:test"
import { FOLLOW_UP_QUEUE } from "./follow-up-queue"
import { DUE_DATES } from "./due-dates"

import { requestTestKit } from "tend/testing"

import { BRIEF_MAX_BYTES, buildBrief, specBrief, specReviewBrief } from "./briefs"
import { LANDING_JUDGMENT } from "./lib/landing-judgment"
import { projectPeerGuidance } from "./lib/projects/peer-guidance"
import { R16_DRIVES_WORK } from "../../testing/r16-fence"
import { EMPTY_MEMORY, type Mode, type SpecReview, type Subject } from "./memory"
import type { Said } from "./lib/lanes/lane"
import type { Settings } from "./settings"
import type { Ticket } from "./sources/contract"

const SETTINGS: Settings = { me: "me", capacity: 5, statePath: "backlog.json", branch: "brian", team: "THE", workspaceRepo: "monorepo", productChannel: "product", dueDates: DUE_DATES, followUpQueue: FOLLOW_UP_QUEUE }

const ticket = (given: Partial<Ticket> & { id: string }): Ticket => ({
  title: `Ticket ${given.id}`, body: "", text: "", url: null, project: null, parent: null, priority: "none", status: "inProgress", state: "In Progress", cycle: null, estimate: null, labels: [], blockedBy: [], sortOrder: 0, assignee: "me", updatedAt: "2026-09-15T09:00:00Z", isGone: false, duplicateOf: null,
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
    const brief = specBrief(subject({ id: "THE-1", title: "Emit Deadline events", body: "When a deadline lands…" }, "on"), SETTINGS)
    expect(brief).toContain("Spec ticket THE-1: Emit Deadline events.")
    expect(brief).not.toContain("assignmentId")
    expect(brief).toContain("When a deadline lands…")
    for (const verb of ["actions.backlog.read", "actions.backlog.search", "actions.backlog.split", "actions.backlog.update", "actions.backlog.comment", "actions.backlog.ask", "actions.backlog.report"]) expect(brief).toContain(verb)
    expect(brief).toContain("`sessions_ask` when only a person can decide")
    expect(brief).not.toContain('to: {kind: "you"}')
    expect(brief).toContain('to: {kind: "ticket", id: "THE-1"}')
    expect(brief).toContain("#product")
    expect(brief).toContain("asks a person's permission")
    expect(brief).toContain('to: {kind: "slack", link}')
    expect(brief).toContain("report `failed` with the reason rather than skipping the thread")
    expect(brief).toContain("Safety refuses Slack posts")
    expect(brief).toContain("Never write code")
    expect(brief).toContain("kind `spec` with `body`, `land` and `why`")
    expect(brief).not.toContain("findings")
  })

  test("every ask outside the board is told to name the ticket it is about, so the row waits on it whatever the session wears", () => {
    const brief = specBrief(subject({ id: "THE-1" }, "on"), SETTINGS)
    expect(brief).toContain('`actions.backlog.ask` with `about: {kind: "ticket", id: "THE-1"}` and `to: {kind: "ticket", id: "THE-1"}`')
  })

  test("the brief carries the landing judgment, switch on or pressed alike, and says what landing and holding is for a spec: a comment on the ticket, or a draft for a person to post", () => {
    for (const mode of ["on", "off"] as const) {
      const brief = specBrief(subject({ id: "THE-1" }, mode), SETTINGS)
      expect(brief).toContain(LANDING_JUDGMENT)
      expect(brief).toContain("Landing here is the spec being commented on the ticket as you filed it: file `spec` with `land: true`.")
      expect(brief).toContain("Holding is filing `spec` with `land: false`")
    }
  })

  test("every write on the way lands at once unless the worker gives `hold` with its why", () => {
    const brief = specBrief(subject({ id: "THE-1" }, "on"), SETTINGS)
    expect(brief).toContain("`actions.backlog.comment`, `create`, `split` and `update` land on the ticket at once unless you give `hold` — one specific sentence why")
  })

  test("the person's own words are not the station's brief; words somebody else left (the builder's questions) ride at its end; the channel is spelled with one hash however it was set", () => {
    const brief = specBrief(subject({ id: "THE-1" }, "on", { text: "Prefer the existing queue.", by: "user" }), { ...SETTINGS, productChannel: "#product-eng", dueDates: DUE_DATES, followUpQueue: FOLLOW_UP_QUEUE })
    expect(brief).not.toContain("Prefer the existing queue.")
    expect(brief).toContain("#product-eng")
    expect(brief).not.toContain("##product-eng")
    const questions = specBrief(subject({ id: "THE-1" }, "on", { text: "The builder sent the ticket back to Spec with questions:\n- which queue?", by: "station" }), SETTINGS)
    expect(questions.endsWith("\nThe builder sent the ticket back to Spec with questions:\n- which queue?")).toBe(true)
  })
})

describe("the build brief", () => {
  test("names the plan, the branch, unclear and ask, and done", () => {
    const brief = buildGoal(subject({ id: "THE-4335", title: "Accept net-new Deadline notifications" }, "on"), SETTINGS, "own")
    expect(brief).toContain("Build ticket THE-4335: Accept net-new Deadline notifications.")
    expect(brief).not.toContain("assignmentId")
    expect(brief).toContain("last spec comment")
    expect(brief).toContain("kind `unclear` and concrete `questions`")
    expect(brief).toContain('to: {kind: "ticket", id: "THE-4335"}')
    expect(brief).toContain("brian/the-4335")
    expect(brief).not.toContain("to-prs")
    expect(brief).toContain("opening the pull request as a draft: open it with `gh pr create --draft`")
    expect(brief).toContain("PRs marks the draft ready as it adopts the handoff — never `gh pr ready`, never mark it ready yourself.")
    expect(brief).toContain("you then open it as a draft and file `done`")
    expect(brief).toContain("file `done` with `summary`, `pr` and `why`")
    expect(brief).not.toContain("{status: \"done\"}")
    expect(brief).toContain("- kind `done` with `summary`, `pr` and `why` once the pull request is open;")
    expect(brief).toContain("- kind `ready` with `summary`, `branch` and `why` when you held it")
    expect(brief).toContain("- kind `nothing` with `reason`")
    expect(brief).toContain("- kind `failed` with `reason`")
  })

  test("a ticket in a batch is one commit on the batch's branch, lands in the batch's one draft pull request, and names itself in every report", () => {
    const brief = buildGoal(subject({ id: "THE-6683", title: "Trim the label" }, "on"), SETTINGS, "batch")
    expect(brief).toContain("Build ticket THE-6683: Trim the label.")
    expect(brief).toContain("its own commit on the batch's branch, THE-6683 in the commit's subject")
    expect(brief).not.toContain("brian/the-6683")
    expect(brief).toContain("one pull request for every ticket in it, as a draft")
    expect(brief).toContain('Every report on this ticket names it: `ticket: "THE-6683"`')
    expect(brief).toContain("- kind `done` with `summary`, `pr` and `why` once the batch's pull request is open;")
    expect(brief).not.toContain("once the pull request is open;")
  })

  test("its asks: the person on its board, the reporter on the ticket named as what it is about", () => {
    const brief = buildGoal(subject({ id: "THE-4335" }, "on"), SETTINGS, "own")
    expect(brief).toContain("`sessions_ask` when only a person can decide, or `actions.backlog.ask` with `about: {kind: \"ticket\", id: \"THE-4335\"}` and `to: {kind: \"ticket\", id: \"THE-4335\"}`")
  })

  test("the brief carries the landing judgment, switch on or pressed alike, and says what landing and holding is for a build: the pull request opened, or the branch pushed and held until a person says Open the pull request", () => {
    for (const mode of ["on", "off"] as const) {
      const brief = buildGoal(subject({ id: "THE-1" }, mode), SETTINGS, "own")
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
    const brief = buildGoal(subject({ id: "THE-9", body: "When a deadline lands, emit one event." }, "on"), SETTINGS, "own")
    expect(brief).toContain("\nWhen a deadline lands, emit one event.\n")
    expect(brief).not.toContain("runs on past what a brief can carry")
  })

  test("a long ticket's body is cut where the brief would overflow, saying where the rest is; the delegation is taken and the brief still ends with its report", async () => {
    expect(new TextEncoder().encode(JSON.stringify(LONG_BODY)).length).toBeGreaterThan(16 * 1024)
    const brief = buildGoal(subject({ id: "THE-9", body: LONG_BODY }, "on"), SETTINGS, "own")
    expect(new TextEncoder().encode(JSON.stringify(brief)).length).toBeLessThanOrEqual(BRIEF_MAX_BYTES)
    expect(brief).toContain("\nStep 0: \"keep\" the ✓ deadline\n")
    expect(brief).not.toContain("Step 899:")
    expect(brief).toContain("The ticket's body runs on past what a brief can carry: read it whole with `actions.backlog.read`.")
    expect(brief).toContain("- kind `failed` with `reason` when you could not finish.")
    expect(await delegated(brief)).toBe(brief)
  })

  test("words somebody else left for the builder, too long even without the body, are cut last, saying so; the delegation is still taken", async () => {
    const words = "Prefer the existing queue. ".repeat(900)
    const brief = buildGoal(subject({ id: "THE-9", body: LONG_BODY }, "on", { text: words, by: "station" }), SETTINGS, "own")
    expect(new TextEncoder().encode(JSON.stringify(brief)).length).toBeLessThanOrEqual(BRIEF_MAX_BYTES)
    expect(brief).not.toContain("Step 0:")
    expect(brief).toContain("The ticket's body runs on past what a brief can carry")
    expect(brief).toContain("\nPrefer the existing queue. Prefer")
    expect(brief).toContain("(These words ran past what a brief can carry and were cut here.)")
    expect(await delegated(brief)).toBe(brief)
  })

  test("the person's own words leave the brief and ride beside it, to be said as their own turn; together they fit, cut last as before", async () => {
    const short = buildBrief(subject({ id: "THE-9", body: "When a deadline lands, emit one event." }, "on", { text: "Start on the decoder first.", by: "user" }), SETTINGS, "own")
    expect(short.goal).not.toContain("Start on the decoder first.")
    expect(short.instruction).toBe("Start on the decoder first.")
    const long = buildBrief(subject({ id: "THE-9", body: LONG_BODY }, "on", { text: "Prefer the existing queue. ".repeat(900), by: "user" }), SETTINGS, "own")
    expect(long.goal).not.toContain("Prefer the existing queue.")
    expect(long.instruction).toContain("(These words ran past what a brief can carry and were cut here.)")
    expect(new TextEncoder().encode(JSON.stringify(long.goal)).length + new TextEncoder().encode(JSON.stringify(long.instruction)).length).toBeLessThanOrEqual(BRIEF_MAX_BYTES)
  })
})

describe("a spec brief and a spec review brief ride mail, whose body is at most 16 KiB", () => {
  const bytes = (text: string) => new TextEncoder().encode(JSON.stringify(text)).length
  const reviewed = (spec: string, verdict: SpecReview["verdict"], findings: readonly string[], body: string): Subject => ({
    ticket: ticket({ id: "THE-6161", body }),
    memory: { ...EMPTY_MEMORY, mode: "on", kept: { kind: "spec-review", spec: { kind: "spec", body: spec, land: true, why: "settled" }, round: 2, verdict, findings } },
  })
  const SPEC_LINE = "The spec names the decoder, the queue and the ✓ deadline.\n"

  test("a revision whose earlier spec is too long leaves it on the ticket and says where to read it; the ticket body and every finding stay", () => {
    const spec = SPEC_LINE.repeat(260)
    const body = "Ticket body line.\n".repeat(230)
    expect(bytes(spec)).toBeGreaterThan(15 * 1024)
    const brief = specBrief(reviewed(spec, "changes", ["Name the queue.", "Say which decoder."], body), SETTINGS)
    expect(bytes(brief)).toBeLessThanOrEqual(BRIEF_MAX_BYTES)
    expect(brief).toContain("The spec it judged is the ticket's last spec comment: read it with `actions.backlog.read`.")
    expect(brief).not.toContain(SPEC_LINE)
    expect(brief).toContain(body)
    expect(brief).toContain("- Name the queue.")
    expect(brief).toContain("- Say which decoder.")
    expect(brief).toContain("- kind `failed` with `reason` when you could not finish.")
  })

  test("a revision that fits carries the earlier spec whole", () => {
    const brief = specBrief(reviewed("A short spec.", "changes", ["Name the queue."], ""), SETTINGS)
    expect(brief).toContain("The spec it judged, in case you start from here:\nA short spec.")
  })

  test("each finding is capped, with a cut mark, so one long finding cannot crowd out the rest", () => {
    const brief = specBrief(reviewed("A short spec.", "changes", ["x".repeat(3000), "Name the queue."], ""), SETTINGS)
    expect(brief).not.toContain("x".repeat(700))
    expect(brief).toContain(`- ${"x".repeat(100)}`)
    expect(brief).toContain("(cut)")
    expect(brief).toContain("- Name the queue.")
  })

  test("a revision with a long ticket body too cuts the body, saying where the rest is", () => {
    const brief = specBrief(reviewed(SPEC_LINE.repeat(260), "changes", ["Name the queue."], "Ticket body line.\n".repeat(900)), SETTINGS)
    expect(bytes(brief)).toBeLessThanOrEqual(BRIEF_MAX_BYTES)
    expect(brief).toContain("The ticket's body runs on past what a brief can carry: read it whole with `actions.backlog.read`.")
    expect(brief).toContain("- Name the queue.")
  })

  test("a spec under review that is too long keeps its head and names where to read the rest", () => {
    const spec = SPEC_LINE.repeat(350)
    expect(bytes(spec)).toBeGreaterThan(20 * 1024)
    const brief = specReviewBrief(reviewed(spec, "pending", [], "Ticket body line.\n"))
    expect(bytes(brief)).toBeLessThanOrEqual(BRIEF_MAX_BYTES)
    expect(brief).toContain(`The spec:\n${SPEC_LINE}${SPEC_LINE}`)
    expect(brief).toContain("read the rest as the ticket's last spec comment")
    expect(brief).toContain("- kind `failed` with `reason` when you could not finish.")
  })

  test("a spec under review that fits stays whole", () => {
    const brief = specReviewBrief(reviewed(SPEC_LINE.repeat(3), "pending", [], ""))
    expect(brief).toContain(`The spec:\n${SPEC_LINE.repeat(3)}`)
    expect(brief).not.toContain("read the rest")
  })
})

describe("no brief names a person", () => {
  test("a spec worker and a builder read 'a person' or the settings' own name, never one written into the brief", () => {
    for (const brief of [specBrief(subject({ id: "THE-1" }, "on"), SETTINGS), buildGoal(subject({ id: "THE-1" }, "on"), SETTINGS, "own")]) {
      expect(brief).not.toMatch(/Brian/)
      expect(brief).toContain("when only a person can decide")
    }
  })
})

describe("a lane on a project", () => {
  const DEADLINES = { id: "p1", name: "Deadlines" }

  test("the spec worker and the builder on a ticket of a project are shown its other sessions and the fence; off a project they are not", () => {
    const guidance = projectPeerGuidance("backlog")
    expect(specBrief(subject({ id: "THE-1", project: DEADLINES }, "on"), SETTINGS)).toContain(guidance)
    expect(buildGoal(subject({ id: "THE-1", project: DEADLINES }, "on"), SETTINGS, "own")).toContain(guidance)
    expect(specBrief(subject({ id: "THE-1" }, "on"), SETTINGS)).not.toContain("## Your project's other sessions")
    expect(buildGoal(subject({ id: "THE-1" }, "on"), SETTINGS, "own")).not.toContain("## Your project's other sessions")
  })

  test("R16: neither brief, whole, chains a ticket after this one or frames the project as owed", () => {
    expect(specBrief(subject({ id: "THE-1", project: DEADLINES }, "on"), SETTINGS)).not.toMatch(R16_DRIVES_WORK)
    expect(buildGoal(subject({ id: "THE-1", project: DEADLINES }, "on"), SETTINGS, "own")).not.toMatch(R16_DRIVES_WORK)
  })
})
