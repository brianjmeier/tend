import { expect } from "bun:test"

import { prompt } from "../../../packages/programs/src/index"
import type { Scenario } from "../scenario"
import { PERSON, agentSaid, callAs, eventually, homeTendy, start, transcript } from "../steps"

const WORDS = "Run the checkout tests on the devbox."

export const onASecondMachine: Scenario = {
  name: "on-a-second-machine",
  proves: "The same on a second machine. The Tendy runs there; calls reach it by Tendy, with no other address.",
  needs: [
    "state/state",
    "state/boot",
    "link/serve",
    "link/link",
    "link/machines",
    "runtime/runtime",
    "runtime/registry",
    "runtime/loader",
    "runtime/admission",
    "runtime/gate",
    "tendies/tendies",
    "tendies/runs",
    "tendies/worktrees",
    "conversations/turns",
    "gardens/gardens",
  ],
  waitsFor: ["a far Tendy's call reaching it through Home: tools.call runs only on the daemon whose run holds the credential", "a second daemon in the acceptance harness"],
  daemons: "two",
  run: async (daemons) => {
    const mac = daemons.daemon(0)
    const devbox = daemons.machine(1)
    const there = daemons.program(1)
    there.play([{ kind: "say", text: "Building on the devbox." }])
    there.play([{ kind: "say", text: "The checkout tests pass." }])

    const builder = await start(mac, await homeTendy(mac), "builder", "Make the checkout page load faster.", devbox, PERSON)
    await eventually(daemons, () => transcript(mac, builder), (rows) => agentSaid(rows, "Building on the devbox."))
    expect(daemons.program(0).launches()).toHaveLength(0)
    expect(there.launches()).toHaveLength(1)

    expect(await mac.call("tendies.say", { tendy: builder, words: WORDS }, PERSON)).toMatchObject({ kind: "done" })
    const rows = await eventually(daemons, () => transcript(mac, builder), (now) => agentSaid(now, "The checkout tests pass."))
    expect(agentSaid(rows, "The checkout tests pass.")).toBe(true)
    expect(there.deliveries()).toContainEqual(prompt(WORDS))
    expect(daemons.program(0).deliveries()).toHaveLength(0)

    expect(await callAs(daemons.daemon(1), builder, "shelf.peek", {})).toMatchObject({ kind: "done" })
    expect(await callAs(mac, builder, "shelf.peek", {})).toMatchObject({ kind: "done" })
    expect((await mac.data()).tendies.find((tendy) => tendy.id === builder)?.machine).toBe(devbox)
  },
}
