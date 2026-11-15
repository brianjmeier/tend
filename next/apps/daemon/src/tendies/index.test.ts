import { describe, expect, test } from "bun:test"
import { resolve } from "node:path"

import { GARDENER, ProgramName, RoleId, starterBoard, startedBy, TendyId, type Answer } from "../../../../packages/protocol/src/index"
import { fakeProgram } from "../../../../packages/programs/src/fake"
import { NONE } from "../../../../packages/programs/src/index"
import { fakeWorld, FAKE_START } from "../../../../packages/world/src/fake"
import { realWorld } from "../../../../packages/world/src/real"
import { loadRegistry } from "../registry/index"
import { runs } from "../runs/index"
import { createDaemonRuntime } from "../scope/daemon-runtime"
import { turns } from "../turns/index"
import { tendies } from "./index"

const ACCEPTANCE = resolve(import.meta.dir, "../../../../tests/acceptance/code")
const BUILDER = RoleId.spelled("builder")

const composed = async () => {
  const loaded = await loadRegistry(realWorld().files, (path) => import(path), ACCEPTANCE)
  if (loaded.kind === "refused") throw new Error(loaded.why)
  const fake = fakeWorld(FAKE_START)
  const program = fakeProgram(ProgramName.spelled("stand-in"), { ...NONE, steer: true }, fake.world)
  const runtime = createDaemonRuntime()
  let touches = 0
  const touched = () => {
    touches += 1
  }
  const kept = turns((tool) => tool, touched)
  const ran = runs({ world: fake.world, program, scope: runtime.scope("runs"), report: () => {}, under: "/under", socket: "/under/tend.sock", helper: { command: "/bun", args: [] }, heard: kept.heard })
  const roster = tendies({ world: fake.world, registry: () => loaded.registry, runs: ran, turns: kept, touched })
  return { roster, program, runtime, fake, touches: () => touches, turns: kept }
}

const startedTendy = (answer: Answer): TendyId => {
  const started = startedBy(answer)
  if (started === null) throw new Error(JSON.stringify(answer))
  return started
}

describe("the roster", () => {
  test("holds the Gardener in Home from the start, with Home's board, and no one else", async () => {
    const { roster, runtime } = await composed()
    const data = roster.data()
    expect(data.tendies.map((tendy) => [tendy.id, tendy.role, tendy.parent])).toEqual([[roster.home, GARDENER, null]])
    expect([data.tendies[0]!.board, data.roles[0]!.id, data.asks, data.drawn, data.pages, data.threads, data.published]).toEqual([starterBoard("home"), GARDENER, [], [], [], [], []])
    await runtime.dispose()
  })

  test("a Tendy started under Home stands under it wearing its role, with its role's board, and its program is launched once", async () => {
    const { roster, program, runtime, touches } = await composed()
    const tendy = startedTendy(await roster.start({ role: BUILDER, parent: roster.home, brief: "", machine: "local" }))
    const started = roster.data().tendies.find((one) => one.id === tendy)!
    expect([started.parent, started.role, started.board, started.state, program.launches().length, touches() > 0]).toEqual([roster.home, BUILDER, starterBoard("garden"), { kind: "idle" }, 1, true])
    await runtime.dispose()
  })

  test("refuses a second Gardener, a role no one wrote, a parent not on the roster and another machine", async () => {
    const { roster, program, runtime } = await composed()
    const refusals = await Promise.all([
      roster.start({ role: GARDENER, parent: roster.home, brief: "", machine: "local" }),
      roster.start({ role: RoleId.spelled("buildr"), parent: roster.home, brief: "", machine: "local" }),
      roster.start({ role: BUILDER, parent: TendyId.spelled("t-nobody"), brief: "", machine: "local" }),
      roster.start({ role: BUILDER, parent: roster.home, brief: "", machine: "devbox" }),
    ])
    expect(refusals.map((one) => (one.kind === "refused" ? one.refusal.kind.kind : one.kind))).toEqual(["denied", "unknown", "unknown", "unreachable"])
    expect([roster.lines().length, program.launches().length]).toEqual([1, 0])
    await runtime.dispose()
  })

  test("words said to a Tendy reach its program and its transcript holds them once; Home's Tendy runs no program yet", async () => {
    const { roster, program, runtime, turns: kept } = await composed()
    const tendy = startedTendy(await roster.start({ role: BUILDER, parent: roster.home, brief: "", machine: "local" }))
    const said = await roster.say({ tendy, words: "put jam on the shelf" })
    const home = await roster.say({ tendy: roster.home, words: "hello" })
    expect([said.kind, home.kind === "refused" ? home.refusal.kind.kind : home.kind]).toEqual(["done", "unreachable"])
    expect([program.deliveries().map((one) => one.text), kept.transcript(tendy)]).toEqual([["put jam on the shelf"], [{ kind: "person", words: "put jam on the shelf" }]])
    await runtime.dispose()
  })

  test("words said while a turn runs are steered in, not refused", async () => {
    const { roster, program, runtime, fake } = await composed()
    fake.processes.script("/bun", { kind: "runs" })
    const tendy = startedTendy(await roster.start({ role: BUILDER, parent: roster.home, brief: "", machine: "local" }))
    program.play([{ kind: "call", tool: "shelf_peek" }])
    await roster.say({ tendy, words: "first" })
    while (roster.lines().find((one) => one.id === tendy)!.state.kind !== "working") await new Promise((resolve) => setTimeout(resolve, 1))
    const second = await roster.say({ tendy, words: "and this" })
    fake.processes.scriptArgs("/bun", [], { kind: "ends", output: { exit: { kind: "code", code: 0 }, stdout: new Uint8Array(), stderr: new Uint8Array() } })
    expect([second.kind, program.deliveries().map((one) => one.mode)]).toEqual(["done", ["prompt", "steer"]])
    await runtime.dispose()
  })
})
