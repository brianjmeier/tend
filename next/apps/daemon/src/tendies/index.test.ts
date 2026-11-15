import { describe, expect, test } from "bun:test"
import { resolve } from "node:path"

import { GARDENER, ProgramName, RoleId, starterBoard, startedBy, TendyId, type Answer } from "../../../../packages/protocol/src/index"
import { fakeProgram } from "../../../../packages/programs/src/fake"
import { NONE, type Capabilities } from "../../../../packages/programs/src/index"
import { fakeWorld, FAKE_START } from "../../../../packages/world/src/fake"
import { realWorld } from "../../../../packages/world/src/real"
import { loadRegistry } from "../registry/index"
import { runs } from "../runs/index"
import { createDaemonRuntime } from "../scope/daemon-runtime"
import { conversations } from "../turns/index"
import { tendies } from "./index"

const ACCEPTANCE = resolve(import.meta.dir, "../../../../tests/acceptance/code")
const BUILDER = RoleId.spelled("builder")
const STEERS: Capabilities = { ...NONE, steer: true }
const ENDS = { kind: "ends", output: { exit: { kind: "code", code: 0 }, stdout: new Uint8Array(), stderr: new Uint8Array() } } as const

const composed = async (can: Capabilities) => {
  const loaded = await loadRegistry(realWorld().files, (path) => import(path), ACCEPTANCE)
  if (loaded.kind === "refused") throw new Error(loaded.why)
  const fake = fakeWorld(FAKE_START)
  const program = fakeProgram(ProgramName.spelled("stand-in"), can, fake.world)
  const runtime = createDaemonRuntime()
  let touches = 0
  const touched = () => {
    touches += 1
  }
  const life = new AbortController()
  runtime.scope("runs").own(() => life.abort())
  const kept = conversations(fake.world, "/under/conversations", (tool) => tool, life.signal, touched)
  const ran = runs({ world: fake.world, program, scope: runtime.scope("runs"), report: () => {}, under: "/under", socket: "/under/tend.sock", helper: { command: "/bun", args: [] }, opened: (tendy, _run, running, able) => { kept.open(tendy, running, able) } })
  const roster = tendies({ world: fake.world, registry: () => loaded.registry, runs: ran, conversations: kept, touched })
  const rows = async (tendy: TendyId) => (await kept.pages(tendy).page(null)).rows.map((row) => row.row)
  return { roster, program, runtime, fake, touches: () => touches, rows }
}

const settle = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 1) })

const working = async (roster: Awaited<ReturnType<typeof composed>>["roster"], tendy: TendyId): Promise<void> => {
  while (roster.lines().find((one) => one.id === tendy)!.state.kind !== "working") await settle()
}

const startedTendy = (answer: Answer): TendyId => {
  const started = startedBy(answer)
  if (started === null) throw new Error(JSON.stringify(answer))
  return started
}

describe("the roster", () => {
  test("holds the Gardener in Home from the start, with Home's board, and no one else", async () => {
    const { roster, runtime } = await composed(STEERS)
    const data = roster.data()
    expect(data.tendies.map((tendy) => [tendy.id, tendy.role, tendy.parent])).toEqual([[roster.home, GARDENER, null]])
    expect([data.tendies[0]!.board, data.roles[0]!.id, data.asks, data.drawn, data.pages, data.threads, data.published]).toEqual([starterBoard("home"), GARDENER, [], [], [], [], []])
    await runtime.dispose()
  })

  test("a Tendy started under Home stands under it wearing its role, with its role's board, and its program is launched once", async () => {
    const { roster, program, runtime, touches } = await composed(STEERS)
    const tendy = startedTendy(await roster.start({ role: BUILDER, parent: roster.home, brief: "", machine: "local" }))
    const started = roster.data().tendies.find((one) => one.id === tendy)!
    expect([started.parent, started.role, started.board, started.state, program.launches().length, touches() > 0]).toEqual([roster.home, BUILDER, starterBoard("garden"), { kind: "idle" }, 1, true])
    await runtime.dispose()
  })

  test("refuses a second Gardener, a role no one wrote, a parent not on the roster and another machine", async () => {
    const { roster, program, runtime } = await composed(STEERS)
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

  test("words said to a Tendy reach its program through its conversation, its transcript holds them once and its line is the agent's last words; Home's Tendy runs no program yet", async () => {
    const { roster, program, runtime, rows } = await composed(STEERS)
    const tendy = startedTendy(await roster.start({ role: BUILDER, parent: roster.home, brief: "", machine: "local" }))
    program.play([{ kind: "say", text: "jam is on the shelf" }])
    const said = await roster.say({ tendy, words: "put jam on the shelf" })
    const home = await roster.say({ tendy: roster.home, words: "hello" })
    await settle()
    expect([said, home.kind === "refused" ? home.refusal.kind.kind : home.kind]).toEqual([{ kind: "done", done: { said: tendy } as never }, "unreachable"])
    expect([program.deliveries().map((one) => one.text), await rows(tendy)]).toEqual([["put jam on the shelf"], [{ kind: "person", words: "put jam on the shelf" }, { kind: "agent", words: "jam is on the shelf" }]])
    expect([roster.data().tendies.find((one) => one.id === tendy)!.line, roster.state(tendy)]).toEqual(["jam is on the shelf", { kind: "idle" }])
    await runtime.dispose()
  })

  test("a Tendy whose run has ended is gone, saying so", async () => {
    const { roster, program, runtime } = await composed(STEERS)
    const tendy = startedTendy(await roster.start({ role: BUILDER, parent: roster.home, brief: "", machine: "local" }))
    program.play([{ kind: "exit", code: 0 }])
    await roster.say({ tendy, words: "go" })
    await settle()
    const after = await roster.say({ tendy, words: "still there?" })
    expect(after).toEqual({ kind: "refused", refusal: { kind: { kind: "gone" }, why: expect.stringContaining("ended") } })
    await runtime.dispose()
  })

  const during = async (can: Capabilities) => {
    const made = await composed(can)
    const { roster, program, fake } = made
    fake.processes.script("/bun", { kind: "runs" })
    const tendy = startedTendy(await roster.start({ role: BUILDER, parent: roster.home, brief: "", machine: "local" }))
    program.play([{ kind: "call", tool: "shelf_peek" }])
    await roster.say({ tendy, words: "first" })
    await working(roster, tendy)
    const second = await roster.say({ tendy, words: "and this" })
    fake.processes.scriptArgs("/bun", [], ENDS)
    while (roster.state(tendy).kind !== "idle") await settle()
    const persons = (await made.rows(tendy)).filter((row) => row.kind === "person")
    await made.runtime.dispose()
    return { second, modes: program.deliveries().map((one) => one.mode), persons }
  }

  test("words said while a turn runs are steered in by a program that steers, and show once (R-664)", async () => {
    const { second, modes, persons } = await during(STEERS)
    expect([second.kind, modes]).toEqual(["done", ["prompt", "steer"]])
    expect(persons).toEqual([{ kind: "person", words: "first" }, { kind: "person", words: "and this" }])
  })

  test("words said while a turn runs in a program that cannot take them are answered queued, wait for the turn, and show once", async () => {
    const { second, modes, persons } = await during(NONE)
    expect(second).toEqual({ kind: "queued", condition: { waitsFor: expect.stringContaining("turn running now to end"), on: { kind: "delivery" } } })
    expect(modes).toEqual(["prompt", "prompt"])
    expect(persons).toEqual([{ kind: "person", words: "first" }, { kind: "person", words: "and this" }])
  })
})
