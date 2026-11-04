import { expect, test } from "bun:test"

import { stationIoFixture } from "../../testing/station-io"
import { EXAMPLE_WORKFLOW_SETTINGS } from "../../example-settings"
import { settingsOf } from "../prs-settings"
import { createWorkflowProfile } from "../workflow-profile"
import { createPrsStation } from "./station"
import { PR_FACTS, prsLead, reviewersLeadSkill } from "./lead"
import { NO_MONITORS } from "../../testing/monitors"
import { BOTH_SIDES_ACTIONS, FIXERS, FIXERS_ONLY_ACTIONS, REVIEWERS, REVIEWERS_ONLY_ACTIONS, type PrSide } from "./side"
import { tendOf } from "./testing/tend"
import { ME, type World } from "./testing/world"

const mine = 10
const theirs = 20
const both = (): World => ({ switches: { fixing: "on", reviewing: "on" }, prs: [
  { number: mine, author: ME, ci: "failing", reviewBot: "reviewedHead" },
  { number: theirs, requestedReviewers: [ME], ci: "green" },
] })

const listedOn = (tend: Awaited<ReturnType<typeof tendOf>>) => tend.rows().map((row) => row.number)
const startedOn = (tend: Awaited<ReturnType<typeof tendOf>>) => tend.happened.flatMap((event) => (event.kind === "started" ? [event.pr] : []))

test("Reviewers lists only other authors' pull requests and never starts a fix", async () => {
  const fixers = await tendOf(both(), { side: FIXERS })
  const tend = await tendOf(both(), { side: REVIEWERS, filesFrom: fixers.files })
  await tend.tick()
  expect(listedOn(tend)).toEqual([theirs])
  expect(startedOn(tend)).toEqual([theirs])
})

test("Fixers lists only Brian's pull requests and never starts a review", async () => {
  const tend = await tendOf(both(), { side: FIXERS })
  await tend.tick()
  expect(listedOn(tend)).toEqual([mine])
  expect(startedOn(tend)).toEqual([mine])
})

test("a merged pull request's worker retires on either side", async () => {
  const fixers = await tendOf({ switches: { fixing: "on" }, prs: [{ number: mine, author: ME, ci: "failing", reviewBot: "reviewedHead" }] }, { side: FIXERS })
  await fixers.tick()
  fixers.worker("sess-1", "resting")
  fixers.github(mine, { isMerged: true })
  await fixers.refresh()
  await fixers.tick()
  expect(fixers.happened.some((event) => event.kind === "retired" && event.session === "sess-1")).toBe(true)

  const reading = await tendOf({ prs: [{ number: theirs, requestedReviewers: [ME], ci: "green" }] }, { side: FIXERS })
  const reviewers = await tendOf({ switches: { reviewing: "on" }, prs: [{ number: theirs, requestedReviewers: [ME], ci: "green" }] }, { side: REVIEWERS, filesFrom: reading.files })
  await reviewers.tick()
  reviewers.worker("sess-1", "resting")
  reading.github(theirs, { isMerged: true })
  await reading.refresh()
  await reviewers.refresh()
  await reviewers.tick()
  expect(reviewers.happened.some((event) => event.kind === "retired" && event.session === "sess-1")).toBe(true)
})

test("each side offers its own actions and the ones both share", () => {
  expect(FIXERS.actions).toEqual(expect.arrayContaining([...FIXERS_ONLY_ACTIONS, ...BOTH_SIDES_ACTIONS]))
  expect(FIXERS.actions).not.toEqual(expect.arrayContaining(["post"]))
  expect(FIXERS.actions).not.toContain("reviewing")
  expect(REVIEWERS.actions).toEqual(expect.arrayContaining([...REVIEWERS_ONLY_ACTIONS, ...BOTH_SIDES_ACTIONS]))
  for (const name of FIXERS_ONLY_ACTIONS) expect(REVIEWERS.actions).not.toContain(name)
})

test("each side's lead presses only actions its station has", () => {
  for (const side of [FIXERS, REVIEWERS]) {
    const unknown = side.lead.actions.filter((name) => !side.actions.includes(name))
    expect(unknown).toEqual([])
  }
})

test("each side's lanes", () => {
  expect(FIXERS.lanes.map((lane) => lane.name)).toEqual(["second-pass", "fix", "revise", "self-review", "verdict", "followups", "rebase", "requeue", "nudge", "rerequest", "cleanup"])
  expect(REVIEWERS.lanes.map((lane) => lane.name)).toEqual(["review", "held-reply", "cleanup"])
})

const stationFor = (side: PrSide) => {
  const profile = createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io)
  const environment = { XDG_STATE_HOME: "/nowhere", PRS_REPOSITORY: "a/b" }
  return createPrsStation(side, profile, { ...settingsOf(side.name, environment, profile.identity.login, profile.repositories.catalog, null, null), leadLadder: "workers", firstLine: null }, { now: () => 0, environment, sleep: async () => {}, random: () => 0, checkoutExists: async () => true })
}

test("a station serves its side's actions and leaves the other side's out", () => {
  const fixers = Object.keys(stationFor(FIXERS).actions ?? {})
  expect(fixers).toEqual(expect.arrayContaining(["fix", "view", "reply", "review", "report"]))
  expect(fixers).not.toContain("post")
  const reviewers = Object.keys(stationFor(REVIEWERS).actions ?? {})
  expect(reviewers).toEqual(expect.arrayContaining(["post", "reviewing", "review", "report"]))
  for (const name of ["fix", "view", "reply", "push", "fixing"]) expect(reviewers).not.toContain(name)
})

test("a side naming an action the station has no code for refuses to build", () => {
  expect(() => stationFor({ ...REVIEWERS, actions: [...REVIEWERS.actions, "notAnAction"] })).toThrow("notAnAction")
})

test("both leads spawn into the lead seat, under the setup's ladder; a worker's spawn names none", () => {
  for (const side of [FIXERS, REVIEWERS]) expect(side.lead.seat).toBe("lead")
  const fence = stationFor(FIXERS).agents!
  expect(fence.programs).toEqual(["pi"])
  expect(fence.seats!.lead!.ladder).toBe("workers")
  expect(fence.seats!.lead!.fence.programs).toContain("claude-code")
  expect(REVIEWERS.lead.ref).not.toBe(FIXERS.lead.ref)
})

test("a lead's spawn carries the seat", async () => {
  const profile = createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io)
  const spawned: { conversation: { seat?: string } }[] = []
  const lead = prsLead(REVIEWERS, "reviewers", { root: "/no-watches", facts: { subject: "pull request", facts: PR_FACTS, held: async (ids: readonly string[]) => ids, read: async () => new Map() }, now: () => "2026-11-03T00:00:00.000Z", newId: profile.execution.newId }, NO_MONITORS)
  const tend = { sessions: { spawn: async (input: { conversation: { seat?: string } }) => { spawned.push(input); return { id: "sess-lead" } }, await: async () => ({ kind: "gone" }) }, grants: { mint: async () => {} } } as never
  await lead.open(tend, [], async () => "/clone")
  expect(spawned[0]!.conversation.seat).toBe("lead")
})

test("the Reviewers lead's skill sends it to no Fixers press", () => {
  const skill = reviewersLeadSkill("reviewers")
  const presses = skill.presses.join("\n")
  expect(presses).toContain("actions.reviewers.post")
  for (const absent of ["actions.reviewers.fix", "actions.reviewers.push", "reassignLease", "mergeRules"]) expect(presses).not.toContain(absent)
})
