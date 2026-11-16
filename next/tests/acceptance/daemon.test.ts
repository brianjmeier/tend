import { describe, expect, test } from "bun:test"

import { TendyId, type Answer } from "../../packages/protocol/src/index"
import { composedHarness } from "./daemon"
import { CODE_FOLDER, Daemons } from "./harness"
import { arm, type Scenario } from "./scenario"
import { aBuilderOnTheDevbox } from "./scenarios/on-a-second-machine"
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
      await expect(daemons.daemon(0).call("boards.presence", { board: { kind: "home" } }, PERSON)).rejects.toThrow("boards.presence answered 404: boards.presence is not served by the daemon yet")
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

  test("speaks for a Tendy with the credential of its latest run", () =>
    onOne(async (daemons) => {
      const home = daemons.daemon(0)
      const builder = await start(home, await homeTendy(home), "builder", "", daemons.machine(0), PERSON)
      expect(doneWith(await home.call("tools.call", { call: "shelf.peek", input: {} }, asTendy(builder)), "items")).toEqual([])
    }))
})

const onTwo = async (run: (daemons: Daemons) => Promise<void>): Promise<void> => {
  const daemons = await Daemons.two(composedHarness)
  try {
    await run(daemons)
  } finally {
    await daemons.stop()
  }
}

const linkOf = async (daemons: Daemons): Promise<string> => (await daemons.daemon(0).call("machines.links", {}, PERSON)).find((one) => one.machine === daemons.machine(1))?.link.kind ?? "unlinked"

const COMMAND = { tool: "Bash", input: { command: "ls" }, call: "command", subject: "ls", cwd: "/work" } as const

type Settled<T> = { readonly kind: "waiting" } | { readonly kind: "settled"; readonly value: T }

const watched = <T>(promise: Promise<T>): (() => Promise<Settled<T>>) => {
  let seen: Settled<T> = { kind: "waiting" }
  void promise.then((value) => { seen = { kind: "settled", value } })
  return async () => seen
}

const whyOf = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.why : answer.kind)

describe("a far Tendy's calls while its link to Home is cut", () => {
  test("its tool call and its program's command answer that Home is unreachable and when it is tried again, never as a supervisor; once Home links again its next call runs at Home", () =>
    onTwo(async (daemons) => {
      const far = daemons.daemon(1)
      const builder = await aBuilderOnTheDevbox(daemons)
      daemons.cut(1)
      await eventually(daemons, () => linkOf(daemons), (kind) => kind !== "connected")
      daemons.clock().advance(20_000)
      const put = await callAs(far, builder, "shelf.put", { item: "jam" })
      const judged = await far.call("gate.judge", COMMAND, asTendy(builder))
      expect(whyOf(put)).toMatch(/^shelf\.put did not run: Home is unreachable: it has not reached this machine since .+, and Home tries this machine again in \d+ s$/)
      expect(judged.kind === "refuse" ? judged.reason : judged.kind).toMatch(/^Bash did not run: Home is unreachable: .+, and Home tries this machine again in \d+ s$/)
      daemons.restore(1)
      await eventually(daemons, () => linkOf(daemons), (kind) => kind === "connected")
      expect(doneWith(await callAs(far, builder, "shelf.put", { item: "honey" }), "items")).toEqual(["honey"])
    }))

  test("a call made while the link is down is sent again once Home links again, and lands at Home once", () =>
    onTwo(async (daemons) => {
      const far = daemons.daemon(1)
      const builder = await aBuilderOnTheDevbox(daemons)
      daemons.cut(1)
      await eventually(daemons, () => linkOf(daemons), (kind) => kind !== "connected")
      const put = watched(callAs(far, builder, "shelf.put", { item: "jam" }))
      daemons.restore(1)
      const landed = await eventually(daemons, put, (seen) => seen.kind === "settled")
      expect(landed.kind === "settled" ? doneWith(landed.value, "items") : "waiting").toEqual(["jam"])
      expect(doneWith(await callAs(far, builder, "shelf.peek", {}), "items")).toEqual(["jam"])
    }))
})
