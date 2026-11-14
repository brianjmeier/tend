import { expect } from "bun:test"

import type { Scenario } from "../scenario"
import { PERSON, agentSaid, callAs, eventually, gardenOn, mailFrom, role, spawn, tendyOf, transcript } from "../steps"

export const reviewerBesideIt: Scenario = {
  name: "reviewer-beside-it",
  proves: "The Builder starts a Reviewer in the same garden. They mail each other, and Home's list shows the garden in its Tendy's words.",
  needs: [
    "state/state",
    "state/boot",
    "link/serve",
    "runtime/runtime",
    "runtime/registry",
    "runtime/loader",
    "runtime/admission",
    "runtime/gate",
    "sessions/sessions",
    "sessions/worktrees",
    "conversations/turns",
    "conversations/mail",
    "gardens/gardens",
    "gardens/boards",
  ],
  daemons: "one",
  run: async (daemons) => {
    const home = daemons.daemon(0)
    const program = daemons.program(0)
    const garden = await gardenOn(home, "checkout", ["builder", "reviewer"], null)
    program.play([{ kind: "say", text: "Built the faster checkout." }])
    program.play([{ kind: "say", text: "Reading the change." }])
    program.play([{ kind: "say", text: "The change reads well." }])
    program.play([{ kind: "say", text: "Reviewed and ready to land." }])

    const builder = await spawn(home, garden, "builder", "Make the checkout page load faster.", PERSON)
    await eventually(daemons, () => transcript(home, builder), (rows) => agentSaid(rows, "Built the faster checkout."))

    expect(await callAs(home, builder, "crew.start", { role: "reviewer", brief: "Review the faster checkout." })).toMatchObject({ kind: "done" })
    const started = await eventually(daemons, () => home.data(), (data) => data.tendies.some((tendy) => tendy.startedBy === builder))
    const reviewer = started.tendies.find((tendy) => tendy.startedBy === builder)
    expect(reviewer?.role).toBe(role("reviewer"))
    expect(reviewer?.garden).toBe(garden)
    if (reviewer === undefined) return
    await eventually(daemons, () => transcript(home, reviewer.session), (rows) => agentSaid(rows, "Reading the change."))

    expect(await callAs(home, builder, "crew.mail", { to: reviewer.session, body: "Ready for review." })).toMatchObject({ kind: "done" })
    const heard = await eventually(daemons, () => transcript(home, reviewer.session), (rows) => mailFrom(rows, builder, "Ready for review."))
    expect(mailFrom(heard, builder, "Ready for review.")).toBe(true)

    expect(await callAs(home, reviewer.session, "crew.mail", { to: builder, body: "Looks good." })).toMatchObject({ kind: "done" })
    const answered = await eventually(daemons, () => transcript(home, builder), (rows) => agentSaid(rows, "Reviewed and ready to land."))
    expect(mailFrom(answered, reviewer.session, "Looks good.")).toBe(true)

    const listed = await eventually(daemons, () => home.data(), (data) => data.tendies.some((tendy) => tendy.session === builder && tendy.line.includes("Reviewed and ready to land.")))
    expect(listed.gardens.find((held) => held.garden.id === garden)?.tendy).toBe(builder)
    expect((await tendyOf(home, builder))?.line).toContain("Reviewed and ready to land.")
  },
}
