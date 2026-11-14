import { expect } from "bun:test"

import type { Scenario } from "../scenario"
import { PERSON, agentSaid, callAs, eventually, homeTendy, mailFrom, role, start, tendyOf, transcript } from "../steps"

export const reviewerBesideIt: Scenario = {
  name: "reviewer-beside-it",
  proves: "The Builder starts a Reviewer in its garden. They mail each other, and Home's list shows the Builder in its own words.",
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
    "gardens/boards",
  ],
  daemons: "one",
  run: async (daemons) => {
    const home = daemons.daemon(0)
    const program = daemons.program(0)
    program.play([{ kind: "say", text: "Built the faster checkout." }])
    program.play([{ kind: "say", text: "Reading the change." }])
    program.play([{ kind: "say", text: "The change reads well." }])
    program.play([{ kind: "say", text: "Reviewed and ready to land." }])

    const builder = await start(home, await homeTendy(home), "builder", "Make the checkout page load faster.", daemons.machine(0), PERSON)
    await eventually(daemons, () => transcript(home, builder), (rows) => agentSaid(rows, "Built the faster checkout."))

    expect(await callAs(home, builder, "crew.start", { role: "reviewer", brief: "Review the faster checkout." })).toMatchObject({ kind: "done" })
    const started = await eventually(daemons, () => home.data(), (data) => data.tendies.some((tendy) => tendy.parent === builder))
    const reviewer = started.tendies.find((tendy) => tendy.parent === builder)
    expect(reviewer?.role).toBe(role("reviewer"))
    if (reviewer === undefined) return
    await eventually(daemons, () => transcript(home, reviewer.id), (rows) => agentSaid(rows, "Reading the change."))

    expect(await callAs(home, builder, "crew.mail", { to: reviewer.id, body: "Ready for review." })).toMatchObject({ kind: "done" })
    const heard = await eventually(daemons, () => transcript(home, reviewer.id), (rows) => mailFrom(rows, builder, "Ready for review."))
    expect(mailFrom(heard, builder, "Ready for review.")).toBe(true)

    expect(await callAs(home, reviewer.id, "crew.mail", { to: builder, body: "Looks good." })).toMatchObject({ kind: "done" })
    const answered = await eventually(daemons, () => transcript(home, builder), (rows) => agentSaid(rows, "Reviewed and ready to land."))
    expect(mailFrom(answered, reviewer.id, "Looks good.")).toBe(true)

    await eventually(daemons, () => home.data(), (data) => data.tendies.some((tendy) => tendy.id === builder && tendy.line.includes("Reviewed and ready to land.")))
    expect((await tendyOf(home, builder))?.line).toContain("Reviewed and ready to land.")
  },
}
