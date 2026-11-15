import { describe, expect, test } from "bun:test"

import { TendyId } from "../../packages/protocol/src/index"
import { composedHarness } from "./daemon"
import { CODE_FOLDER, Daemons } from "./harness"
import { arm, type Scenario } from "./scenario"
import { PERSON, asTendy, callAs, doneWith, eventually, homeTendy, role, start } from "./steps"

const onOne = async (run: (daemons: Daemons) => Promise<void>): Promise<void> => {
  const daemons = await Daemons.one(composedHarness)
  try {
    await run(daemons)
  } finally {
    await daemons.stop()
  }
}

const PLANTER = `import { defineRole } from "tend"

export default defineRole({
  id: "planter",
  tools: ["shelf.peek"],
  listens: [],
  supervises: [],
  skills: [],
  settings: [],
  secrets: [],
  template: "garden",
  helpers: [],
  supervisedBy: [],
  worksIn: { kind: "folder" },
})
`

const scenarioOf = (run: Scenario["run"]): Scenario => ({ name: "harness", proves: "The harness holds.", needs: [], waitsFor: [], daemons: "one", run })

describe("the acceptance harness, composing the real daemon on the fake world", () => {
  test("answers tendies.list to the person, with Home's Tendy planted", () =>
    onOne(async (daemons) => {
      const listed = await daemons.daemon(0).call("tendies.list", {}, PERSON)
      expect(listed.filter((tendy) => tendy.parent === null)).toHaveLength(1)
      expect(daemons.world(0).sockets.listening()).toEqual(["/machines/local/tend.sock"])
    }))

  test("refuses a Tendy's call in words when that Tendy has no run", () =>
    onOne(async (daemons) => {
      const nobody = TendyId.spelled("t-nobody")
      await expect(callAs(daemons.daemon(0), nobody, "shelf.peek", {})).rejects.toThrow("the Tendy t-nobody has no run, so it holds no credential to call with")
    }))

  test("refuses a Tendy's call in words once its run has ended", () =>
    onOne(async (daemons) => {
      const home = daemons.daemon(0)
      const builder = await start(home, await homeTendy(home), "builder", "", daemons.machine(0), PERSON)
      expect(daemons.program(0).launches()).toHaveLength(1)
      expect(await home.call("tendies.takeRole", { tendy: builder, role: role("fixer") }, PERSON)).toMatchObject({ kind: "done" })
      await expect(callAs(home, builder, "shelf.peek", {})).rejects.toThrow(`tools.call: the Tendy ${builder} has no live run`)
    }))

  test("throws the daemon's words when it answers other than 200", () =>
    onOne(async (daemons) => {
      await expect(daemons.daemon(0).call("boards.keep", { board: { kind: "home" }, proposal: "p-1" }, PERSON)).rejects.toThrow("boards.keep answered 404: boards.keep is not served by the daemon yet")
    }))

  test("throws for the hands nothing serves", () =>
    onOne(async (daemons) => {
      await expect(daemons.daemon(0).call("tendies.list", {}, { kind: "tend" })).rejects.toThrow("nothing serves the tend hand")
      await expect(daemons.daemon(0).call("tendies.list", {}, { kind: "machine", machine: "devbox" })).rejects.toThrow("nothing serves the machine hand")
    }))

  test("answers the daemon's data as it is after a change", () =>
    onOne(async (daemons) => {
      const home = daemons.daemon(0)
      expect((await home.data()).tendies).toHaveLength(1)
      const builder = await start(home, await homeTendy(home), "builder", "", daemons.machine(0), PERSON)
      expect((await home.data()).tendies.map((tendy) => tendy.id)).toContain(builder)
    }))

  test("serves a role written into the code folder after eventually lets the loader beat", () =>
    onOne(async (daemons) => {
      const home = daemons.daemon(0)
      expect((await home.call("roles.list", {}, PERSON)).map((info) => info.id)).not.toContain(role("planter"))
      await daemons.world(0).files.writeAtomic(`${CODE_FOLDER}/roles/planter.ts`, new TextEncoder().encode(PLANTER))
      const listed = await eventually(daemons, () => home.call("roles.list", {}, PERSON), (roles) => roles.some((info) => info.id === role("planter")))
      expect(listed.map((info) => info.id)).toContain(role("planter"))
    }))

  test("fails a scenario that leaves a played turn no prompt took, and still stops its daemon", async () => {
    const seen: string[] = []
    const arming = arm(
      scenarioOf(async (daemons) => {
        daemons.program(0).play([{ kind: "say", text: "Nobody asked." }])
        seen.push(...daemons.world(0).sockets.listening())
      }),
      composedHarness,
      [],
    )
    expect(arming.kind).toBe("armed")
    if (arming.kind === "armed") await expect(arming.run()).rejects.toThrow("local's program was given 1 turn(s) to play that no prompt ever took")
    expect(seen).toEqual(["/machines/local/tend.sock"])
  })

  test("runs two scenarios one after the other on daemons that share nothing", async () => {
    const counts: (readonly [boolean, boolean])[] = []
    const scenario = scenarioOf(async (daemons) => {
      const home = daemons.daemon(0)
      const files = daemons.world(0).files
      const planter = `${CODE_FOLDER}/roles/planter.ts`
      counts.push([(await home.call("roles.list", {}, PERSON)).some((info) => info.id === role("planter")), (await files.kind(planter)).kind !== "missing"])
      await files.writeAtomic(planter, new TextEncoder().encode(PLANTER))
      await eventually(daemons, () => home.call("roles.list", {}, PERSON), (roles) => roles.some((info) => info.id === role("planter")))
    })
    for (const _ of [1, 2]) {
      const arming = arm(scenario, composedHarness, [])
      if (arming.kind === "armed") await arming.run()
    }
    expect(counts).toEqual([
      [false, false],
      [false, false],
    ])
  })

  test("refuses two daemons in words until a far Tendy's call reaches it through Home", async () => {
    await expect(Daemons.two(composedHarness)).rejects.toThrow("the acceptance harness composes only Home's daemon on local")
  })

  test("speaks for a Tendy with the credential of its latest run", () =>
    onOne(async (daemons) => {
      const home = daemons.daemon(0)
      const builder = await start(home, await homeTendy(home), "builder", "", daemons.machine(0), PERSON)
      expect(doneWith(await home.call("tools.call", { call: "shelf.peek", input: {} }, asTendy(builder)), "items")).toEqual([])
    }))
})
