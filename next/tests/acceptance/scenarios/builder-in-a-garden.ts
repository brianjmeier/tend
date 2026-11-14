import { expect } from "bun:test"

import { prompt } from "../../../packages/programs/src/index"
import type { Scenario } from "../scenario"
import { PERSON, agentSaid, eventually, gardenOn, role, spawn, tendyOf, transcript } from "../steps"

const BRIEF = "Make the checkout page load faster."
const WORDS = "Start with the slowest query."

export const builderInAGarden: Scenario = {
  name: "builder-in-a-garden",
  proves: "From Home, the person starts a Builder Tendy in a garden. It runs a program and its rows come back to the board.",
  needs: [
    "state/state",
    "state/boot",
    "link/serve",
    "runtime/registry",
    "runtime/loader",
    "sessions/sessions",
    "sessions/worktrees",
    "conversations/turns",
    "gardens/gardens",
    "gardens/boards",
  ],
  daemons: "one",
  run: async (daemons) => {
    const home = daemons.daemon(0)
    const program = daemons.program(0)
    const garden = await gardenOn(home, "checkout", ["builder"], null)
    program.play([{ kind: "say", text: "Reading the checkout code." }, { kind: "say", text: "The page waits on one query." }])
    program.play([{ kind: "say", text: "The slowest query is the cart total." }])

    const builder = await spawn(home, garden, "builder", BRIEF, PERSON)
    const first = await eventually(daemons, () => transcript(home, builder), (rows) => agentSaid(rows, "The page waits on one query."))
    expect(agentSaid(first, "Reading the checkout code.")).toBe(true)
    expect(agentSaid(first, "The page waits on one query.")).toBe(true)
    expect(program.launches()).toHaveLength(1)
    expect(program.deliveries()[0]?.text).toContain(BRIEF)

    expect(await home.call("sessions.say", { session: builder, words: WORDS }, PERSON)).toMatchObject({ kind: "done" })
    const rows = await eventually(daemons, () => transcript(home, builder), (now) => agentSaid(now, "The slowest query is the cart total."))
    expect(rows.some((row) => row.kind === "person" && row.words === WORDS)).toBe(true)
    expect(agentSaid(rows, "The slowest query is the cart total.")).toBe(true)
    expect(program.deliveries()).toContainEqual(prompt(WORDS))

    const tendy = await tendyOf(home, builder)
    expect(tendy?.garden).toBe(garden)
    expect(tendy?.role).toBe(role("builder"))
    const held = (await home.data()).gardens.find((each) => each.garden.id === garden)
    expect(held?.board.template.regions.some((region) => region.component === "conversation")).toBe(true)
  },
}
