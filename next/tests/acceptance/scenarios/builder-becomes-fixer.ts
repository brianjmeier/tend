import { expect } from "bun:test"

import type { Scenario } from "../scenario"
import { PERSON, agentSaid, callAs, doneWith, eventually, gardenOn, role, spawn, tendyOf, transcript } from "../steps"

export const builderBecomesFixer: Scenario = {
  name: "builder-becomes-fixer",
  proves: "A Builder becomes a Fixer. It keeps its conversation, its garden and the Tendies it started, and takes the Fixer's tools and rules.",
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
  ],
  daemons: "one",
  run: async (daemons) => {
    const home = daemons.daemon(0)
    const program = daemons.program(0)
    const garden = await gardenOn(home, "checkout", ["builder", "reviewer", "fixer"], null)
    program.play([{ kind: "say", text: "Built the faster checkout." }])
    program.play([{ kind: "say", text: "Reviewing the change." }])
    program.play([{ kind: "say", text: "Fixing what the review found." }])

    const builder = await spawn(home, garden, "builder", "Make the checkout page load faster.", PERSON)
    await eventually(daemons, () => transcript(home, builder), (rows) => agentSaid(rows, "Built the faster checkout."))
    expect(await callAs(home, builder, "crew.start", { role: "reviewer", brief: "Review the faster checkout." })).toMatchObject({ kind: "done" })
    const started = await eventually(daemons, () => home.data(), (data) => data.tendies.some((tendy) => tendy.startedBy === builder))
    const reviewer = started.tendies.find((tendy) => tendy.startedBy === builder)?.session ?? null
    expect(reviewer).not.toBeNull()

    expect(await home.call("sessions.takeRole", { session: builder, role: role("fixer") }, PERSON)).toMatchObject({ kind: "done" })
    const fixer = await eventually(daemons, () => tendyOf(home, builder), (tendy) => tendy?.role === "fixer")
    expect(fixer?.role).toBe(role("fixer"))
    expect(fixer?.garden).toBe(garden)
    expect((await home.data()).tendies.filter((tendy) => tendy.startedBy === builder).map((tendy) => tendy.session)).toEqual(reviewer === null ? [] : [reviewer])

    const fixerWords = await home.call("roles.words", { role: role("fixer") }, PERSON)
    expect(fixerWords.tools).toContain("shelf.count")
    expect(doneWith(await callAs(home, builder, "shelf.count", {}), "count")).toBe(0)
    expect((await callAs(home, builder, "shelf.put", { item: "jam" })).kind).toBe("refused")

    expect(await home.call("sessions.say", { session: builder, words: "Fix what the review found." }, PERSON)).toMatchObject({ kind: "done" })
    const rows = await eventually(daemons, () => transcript(home, builder), (now) => agentSaid(now, "Fixing what the review found."))
    expect(agentSaid(rows, "Built the faster checkout.")).toBe(true)
    expect(agentSaid(rows, "Fixing what the review found.")).toBe(true)
    const relaunched = program.launches().slice(2)
    expect(relaunched.every((plan) => plan.resume?.kind === "continue")).toBe(true)
  },
}
