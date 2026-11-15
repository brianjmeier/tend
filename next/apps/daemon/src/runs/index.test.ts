import { afterAll, describe, expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { ProgramName, TendyId } from "../../../../packages/protocol/src/index"
import { fakeProgram } from "../../../../packages/programs/src/fake"
import { NONE, prompt, type Program, type ProgramEvent } from "../../../../packages/programs/src/index"
import { fakeWorld, FAKE_START } from "../../../../packages/world/src/fake"
import { command, type Group, type World } from "../../../../packages/world/src/index"
import { realWorld } from "../../../../packages/world/src/real"
import { createDaemonRuntime } from "../scope/daemon-runtime"
import { runs, TOKEN_VARIABLE } from "./index"

const BUILDER = TendyId.spelled("t-builder")
const HELPER = { command: "/opt/bun", args: ["/next/apps/helper/src/main.ts"] }
const folders: string[] = []

afterAll(async () => {
  await Promise.all(folders.map((folder) => rm(folder, { recursive: true, force: true })))
})

const composed = (world: World, program: Program) => {
  const runtime = createDaemonRuntime()
  const heard: ProgramEvent[] = []
  const reported: string[] = []
  const kept = runs({
    world,
    program,
    scope: runtime.scope("runs"),
    report: (what, error) => reported.push(`${what}: ${String(error)}`),
    under: "/under",
    socket: "/under/tend.sock",
    helper: HELPER,
    heard: (_tendy, event) => heard.push(event),
  })
  return { runtime, kept, heard, reported }
}

const settle = async (until: () => boolean): Promise<void> => {
  for (let turn = 0; turn < 200 && !until(); turn += 1) await new Promise((resolve) => setTimeout(resolve, 1))
}

describe("runs", () => {
  test("a launch draws the run's credential and folders and starts the helper with the credential in its environment", async () => {
    const fake = fakeWorld(FAKE_START)
    const program = fakeProgram(ProgramName.spelled("stand-in"), NONE, fake.world)
    const { runtime, kept } = composed(fake.world, program)
    const launched = await kept.launch({ tendy: BUILDER, skills: [], brief: "build it" })
    if (launched.kind !== "launched") throw new Error(launched.why)
    const plan = program.launches()[0]!
    const token = plan.mcp.env[TOKEN_VARIABLE]!
    expect([plan.cwd, plan.folder, plan.mcp.command, plan.mcp.args]).toEqual([
      `/under/work/${BUILDER}`,
      `/under/runs/${launched.run}`,
      "/opt/bun",
      ["/next/apps/helper/src/main.ts", "mcp", "--socket", "/under/tend.sock"],
    ])
    expect([token.length, kept.holder(token), plan.guidance.items.at(-1), kept.all().map((run) => [run.tendy, run.ended])]).toEqual([64, BUILDER, "Your brief: build it", [[BUILDER, null]]])
    expect(plan.mcp.args.some((arg) => arg.includes(token))).toBe(false)
    await runtime.dispose()
  })

  test("a Tendy has one live run: a second launch is refused, and exactly one run was launched", async () => {
    const fake = fakeWorld(FAKE_START)
    const program = fakeProgram(ProgramName.spelled("stand-in"), NONE, fake.world)
    const { runtime, kept } = composed(fake.world, program)
    const both = await Promise.all([kept.launch({ tendy: BUILDER, skills: [], brief: "" }), kept.launch({ tendy: BUILDER, skills: [], brief: "" })])
    expect([both.map((one) => one.kind).sort(), program.launches().length]).toEqual([["launched", "refused"], 1])
    await runtime.dispose()
  })

  test("what is delivered reaches the program and what the program says is heard, its resume token kept on the record", async () => {
    const fake = fakeWorld(FAKE_START)
    const program = fakeProgram(ProgramName.spelled("stand-in"), NONE, fake.world)
    const { runtime, kept, heard } = composed(fake.world, program)
    await kept.launch({ tendy: BUILDER, skills: [], brief: "" })
    program.play([{ kind: "say", text: "on it" }])
    expect(await kept.deliver(BUILDER, prompt("go"))).toEqual({ kind: "taken" })
    await settle(() => heard.some((event) => event.kind === "turn-ended"))
    expect(program.deliveries().map((one) => one.text)).toEqual(["go"])
    expect(heard.map((event) => event.kind)).toEqual(["launched", "resumable", "turn-started", "item-opened", "text-delta", "item-closed", "turn-ended"])
    expect(kept.all()[0]!.token as string | null).toBe("conversation-id-2")
    await runtime.dispose()
  })

  test("stopping the daemon stops the run: its record says so, its credential opens nothing and nothing more is delivered", async () => {
    const fake = fakeWorld(FAKE_START)
    const program = fakeProgram(ProgramName.spelled("stand-in"), NONE, fake.world)
    const { runtime, kept } = composed(fake.world, program)
    await kept.launch({ tendy: BUILDER, skills: [], brief: "" })
    const token = program.launches()[0]!.mcp.env[TOKEN_VARIABLE]!
    await runtime.dispose()
    expect([kept.all()[0]!.ended?.why, kept.holder(token), await kept.deliver(BUILDER, prompt("late"))]).toEqual([{ kind: "stopped", by: { kind: "tend" } }, null, { kind: "gone" }])
  })

  test("a program in its own process group is ended with the daemon (R-637)", async () => {
    const world = realWorld()
    const under = await mkdtemp(join(tmpdir(), "tend-runs-"))
    folders.push(under)
    const groups: Group[] = []
    const sleeper: Program = {
      ...fakeProgram(ProgramName.spelled("sleeper"), NONE, world),
      launch: async (plan, signal) => {
        const started = await world.processes.group(command("/bin/sleep", ["600"], plan.cwd))
        if (started.kind !== "started") return { kind: "missing", why: started.kind }
        groups.push(started.group)
        const ended = new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }))
        return {
          kind: "running",
          running: {
            deliver: async () => ({ kind: "taken" }),
            stop: async () => ({ kind: "nothing-running" }),
            events: async function* () {
              await ended
              await started.group.kill()
            },
          },
        }
      },
    }
    const runtime = createDaemonRuntime()
    const kept = runs({ world, program: sleeper, scope: runtime.scope("runs"), report: () => {}, under, socket: `${under}/tend.sock`, helper: HELPER, heard: () => {} })
    await kept.launch({ tendy: BUILDER, skills: [], brief: "" })
    const pgid = groups[0]!.id.pgid
    const aliveBefore = (() => {
      try {
        return process.kill(-pgid, 0)
      } catch {
        return false
      }
    })()
    await runtime.dispose()
    const exit = await groups[0]!.wait()
    expect([aliveBefore, exit]).toEqual([true, { kind: "signal", signal: 9 }])
  })
})
