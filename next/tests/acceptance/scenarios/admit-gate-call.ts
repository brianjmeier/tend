import { expect } from "bun:test"

import { LET_THROUGH } from "../code/roles/judge"
import type { Ask } from "../../../packages/protocol/src/index"
import type { Scenario } from "../scenario"
import { PERSON, agentSaid, callAs, doneWith, eventually, gardenOn, spawn, transcript } from "../steps"

const offersLetThrough = (ask: Ask): boolean => ask.questions.some((question) => question.options.some((option) => option.label === LET_THROUGH))

export const admitGateCall: Scenario = {
  name: "admit-gate-call",
  proves: "A tool call goes admit, gate, call. One the gate refuses becomes a line in Needs you; the person's answer lets it through.",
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
    "sessions/code-tendies",
    "conversations/turns",
    "conversations/asks",
    "gardens/gardens",
  ],
  daemons: "one",
  run: async (daemons) => {
    const home = daemons.daemon(0)
    const garden = await gardenOn(home, "larder", ["builder"], null)
    expect(await home.call("gardens.safety", { garden, safety: "reviewing", carries: [] }, PERSON)).toBeDefined()
    daemons.program(0).play([{ kind: "say", text: "Ready to stock the shelf." }])
    const builder = await spawn(home, garden, "builder", "Stock the shelf.", PERSON)
    await eventually(daemons, () => transcript(home, builder), (rows) => agentSaid(rows, "Ready to stock the shelf."))

    const unpicked = await callAs(home, builder, "shelf.count", {})
    expect(unpicked.kind).toBe("refused")

    expect(doneWith(await callAs(home, builder, "shelf.peek", {}), "items")).toEqual([])

    const held = await callAs(home, builder, "shelf.put", { item: "jam" })
    expect(held.kind).toBe("queued")
    const needsYou = await eventually(daemons, () => home.call("asks.list", {}, PERSON), (asks) => asks.some(offersLetThrough))
    const ask = needsYou.find(offersLetThrough)
    expect(ask).toBeDefined()
    if (ask === undefined) return
    expect((await home.data()).asks.map((each) => each.id)).toContain(ask.id)
    expect(doneWith(await callAs(home, builder, "shelf.peek", {}), "items")).toEqual([])

    const answered = await home.call("asks.answer", { ask: ask.id, values: [LET_THROUGH] }, PERSON)
    expect(answered.ask).toBe(ask.id)
    expect(answered.by).toBe("person")
    const shelf = await eventually(daemons, () => callAs(home, builder, "shelf.peek", {}), (answer) => JSON.stringify(doneWith(answer, "items")) === JSON.stringify(["jam"]))
    expect(doneWith(shelf, "items")).toEqual(["jam"])
    expect((await home.call("asks.list", {}, PERSON)).map((each) => each.id)).not.toContain(ask.id)
  },
}
