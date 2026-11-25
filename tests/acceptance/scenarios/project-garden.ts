import { expect } from "bun:test"

import { SayId, SettingId, type Answer } from "../../../packages/protocol/src/index"
import { realWorld } from "../../../packages/world/src/real"

import { approvalOf, ASKED_FIRST, buildingWords } from "../../own/toolkits/project/index"
import { NOT_A_PULL_REQUEST } from "../../own/toolkits/review-loop/index"
import { OWN_FOLDER } from "../harness"
import type { Scenario } from "../scenario"
import { PERSON, agentSaid, callAs, doneWith, eventually, homeTendy, role, transcript, yoloAtHome } from "../steps"

const OWN = new URL("../../own/", import.meta.url).pathname

const YOURS = ["toolkits/review-loop/index.ts", "toolkits/review-loop/words.ts", "toolkits/approval/index.ts", "toolkits/approval/card.ts", "toolkits/project/index.ts", "roles/planner.ts"] as const

const PLAN = "The kitchen gets a shelf, a lamp and a hook."

const TICKETS = ["Build the shelf.", "Build the lamp.", "Build the hook."]

export const projectGarden: Scenario = {
  name: "project-garden",
  proves: "From your folder, the head of a garden starts a project in one turn. Its planner's plan waits for the person's press, and once pressed the plan handed in twice starts one Builder per ticket, each in the review loop.",
  needs: [
    "state/state",
    "state/boot",
    "link/serve",
    "runtime/runtime",
    "runtime/registry",
    "runtime/loader",
    "runtime/admission",
    "runtime/gate",
    "tendies/tendies",
    "tendies/runs",
    "tendies/worktrees",
    "conversations/turns",
    "conversations/mail",
    "gardens/gardens",
    "gardens/settings",
    "gardens/boards",
  ],
  waitsFor: [],
  daemons: "one",
  automations: "off",
  run: async (daemons) => {
    const home = daemons.daemon(0)
    const program = daemons.program(0)
    const files = daemons.world(0).files
    for (const path of YOURS) {
      const at = `${OWN_FOLDER}/${path}`
      await files.createDirAll(at.slice(0, at.lastIndexOf("/")))
      await files.writeAtomic(at, await realWorld().files.read(`${OWN}${path}`))
    }
    program.play([{ kind: "say", text: "Starting the kitchen project." }])
    program.play([{ kind: "say", text: "Planning the kitchen." }])
    program.play([{ kind: "say", text: "Handing the approved plan in." }])
    for (const _ of TICKETS) program.play([{ kind: "say", text: "Building my ticket." }])

    const garden = await homeTendy(home)
    await yoloAtHome(home)
    expect(await home.call("settings.writeHere", { id: SettingId.spelled("code.own"), path: [], value: OWN_FOLDER }, PERSON)).toMatchObject({ kind: "done" })
    const carries = [{ role: "gardener", toolkit: "project" }, { role: "gardener", toolkit: "review-loop" }]
    const carried = await eventually(daemons, () => home.call("settings.write", { tendy: garden, id: SettingId.spelled("roles.carry"), path: [], value: carries }, PERSON), (answer) => answer.kind === "done")
    expect(carried.kind).toBe("done")

    expect(await home.call("tendies.say", { tendy: garden, words: "Plan the kitchen and build it.", id: SayId.spelled("say-kitchen"), goes: "now", files: [] }, PERSON)).toMatchObject({ kind: "done" })
    await eventually(daemons, () => transcript(home, garden), (rows) => agentSaid(rows, "Starting the kitchen project."))
    expect(await callAs(home, garden, "project.start", { brief: "Plan the kitchen." })).toMatchObject({ kind: "done" })
    const planned = await eventually(daemons, () => home.data(), (data) => data.tendies.some((tendy) => tendy.role === role("planner")))
    const planner = planned.tendies.find((tendy) => tendy.role === role("planner"))!
    expect(planner.parent).toBe(garden)
    await eventually(daemons, () => transcript(home, planner.id), (rows) => agentSaid(rows, "Planning the kitchen."))

    const plan = () => callAs(home, planner.id, "project.plan", { plan: PLAN, tickets: TICKETS })
    expect(doneWith(await plan(), "asked")).toBe(ASKED_FIRST)
    const approval = approvalOf(PLAN, TICKETS)
    expect(await callAs(home, planner.id, "approval.approve", { what: approval.what, items: [...approval.items] })).toMatchObject({ kind: "refused" })
    const pressing = home.call("boards.press", { board: { kind: "tendy", tendy: planner.id }, region: "canvas" as never, at: 0, label: "Approve", tool: "approval.approve", input: { what: approval.what, items: [...approval.items] } }, PERSON)
    const pressed: { answer: Answer | null } = { answer: null }
    void pressing.then((answer) => {
      pressed.answer = answer
    })
    expect(await eventually(daemons, async () => pressed.answer, (answer) => answer !== null)).toMatchObject({ kind: "done" })
    await eventually(daemons, () => transcript(home, planner.id), (rows) => agentSaid(rows, "Handing the approved plan in."))
    expect([doneWith(await plan(), "building"), doneWith(await plan(), "building")]).toEqual([buildingWords({ started: 3, had: 0, starting: 0, failed: [] }), buildingWords({ started: 0, had: 3, starting: 0, failed: [] })])

    const built = await eventually(daemons, () => home.data(), (data) => data.tendies.filter((tendy) => tendy.role === role("builder")).length >= TICKETS.length)
    const builders = built.tendies.filter((tendy) => tendy.role === role("builder"))
    expect(builders.map((tendy) => tendy.parent)).toEqual(TICKETS.map(() => garden))
    for (const builder of builders) await eventually(daemons, () => transcript(home, builder.id), (rows) => agentSaid(rows, "Building my ticket."))
    const handedIn = await Promise.all(builders.map((builder) => callAs(home, builder.id, "review-loop.handIn", { words: "Built.", pullRequest: "PR 1" })))
    expect(handedIn.map((answer) => (answer.kind === "refused" ? answer.refusal.why : answer.kind))).toEqual(TICKETS.map(() => NOT_A_PULL_REQUEST))

    const listed = await home.call("tendies.list", {}, PERSON)
    expect([listed.filter((tendy) => tendy.role === role("builder")).length, listed.find((tendy) => tendy.id === garden)?.turns]).toEqual([TICKETS.length, 1])
  },
}
