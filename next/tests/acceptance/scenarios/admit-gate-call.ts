import { expect } from "bun:test"

import { LET_THROUGH } from "../code/roles/safety"
import type { Ask } from "../../../packages/protocol/src/index"
import type { Scenario } from "../scenario"
import { PERSON, agentSaid, callAs, doneWith, eventually, homeTendy, role, start, transcript } from "../steps"

const offersLetThrough = (ask: Ask): boolean => ask.questions.some((question) => question.options.some((option) => option.label === LET_THROUGH))

export const admitGateCall: Scenario = {
  name: "admit-gate-call",
  proves: "A tool call is admitted, held for the supervisor that covers its Tendy, then called. One the supervisor asks about becomes a line in Needs you; the person's answer lets it through.",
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
    "conversations/asks",
    "gardens/gardens",
  ],
  waitsFor: ["the ruling on whether a supervisor asks the person (backlog/gardens/rebuild.md): the daemon refuses safety's ask as unreachable"],
  daemons: "one",
  run: async (daemons) => {
    const home = daemons.daemon(0)
    const parent = await homeTendy(home)
    expect(await home.call("tendies.supervise", { tendy: parent, supervisors: [role("safety")] }, PERSON)).toBeDefined()
    daemons.program(0).play([{ kind: "say", text: "Ready to stock the shelf." }])
    const builder = await start(home, parent, "builder", "Stock the shelf.", daemons.machine(0), PERSON)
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
    expect(ask.from).toBe(builder)
    expect((await home.data()).asks.map((each) => each.id)).toContain(ask.id)
    expect(doneWith(await callAs(home, builder, "shelf.peek", {}), "items")).toEqual([])

    const answered = await home.call("asks.answer", { ask: ask.id, values: [LET_THROUGH] }, PERSON)
    expect(answered.ask).toBe(ask.id)
    expect(answered.by).toBe("person")
    const shelf = await eventually(daemons, () => callAs(home, builder, "shelf.peek", {}), (answer) => JSON.stringify(doneWith(answer, "items")) === JSON.stringify(["jam"]))
    expect(doneWith(shelf, "items")).toEqual(["jam"])
    expect((await home.call("asks.list", {}, PERSON)).map((each) => each.id)).not.toContain(ask.id)

    expect((await home.call("tendies.list", {}, PERSON)).map((tendy) => tendy.role)).not.toContain(role("safety"))
    expect((await transcript(home, builder)).filter((row) => row.kind === "mail")).toEqual([])
  },
}
