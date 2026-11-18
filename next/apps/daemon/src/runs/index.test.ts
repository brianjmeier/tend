import { afterAll, describe, expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { ProgramName, TendyId } from "../../../../packages/protocol/src/index"
import type { ProgramEntry } from "../../../../packages/programs/src/entries"
import { fakeAdapters, fakeEntry, fakeProgram } from "../../../../packages/programs/src/fake"
import { CredentialName, NONE, prompt, resumeToken, type Program, type ProgramEvent, type Route, type Running } from "../../../../packages/programs/src/index"
import { fakeWorld, FAKE_START } from "../../../../packages/world/src/fake"
import { command, type Group, type MachineId, type World } from "../../../../packages/world/src/index"
import { realWorld } from "../../../../packages/world/src/real"
import { createDaemonRuntime } from "../scope/daemon-runtime"
import { runs, TOKEN_VARIABLE } from "./index"
import { installUnder } from "../../../../packages/world/src/install"

const BUILDER = TendyId.spelled("t-builder")
const OTHER = TendyId.spelled("t-other")
const ONE: Route = { program: ProgramName.spelled("stand-in"), credential: { kind: "home", name: CredentialName.spelled("one") }, model: null, effort: null }
const TWO: Route = { ...ONE, credential: { kind: "home", name: CredentialName.spelled("two") } }
const STAND_IN: Route = { program: ProgramName.spelled("stand-in"), credential: { kind: "own" }, model: null, effort: null }
const HELPER = { command: "/opt/bun", args: ["/next/apps/helper/src/main.ts"] }
const HERE = "local" as MachineId
const folders: string[] = []

afterAll(async () => {
  await Promise.all(folders.map((folder) => rm(folder, { recursive: true, force: true })))
})

const composed = (world: World, program: Program, reads: boolean) => listing(world, [program], [fakeEntry(program, HERE)], reads)

const listing = (world: World, programs: readonly Program[], listed: readonly ProgramEntry[], reads: boolean) => {
  const runtime = createDaemonRuntime()
  const seen: ProgramEvent[] = []
  const reported: string[] = []
  const handed: Running[] = []
  const read = async (running: Running): Promise<void> => {
    for await (const event of running.events()) seen.push(event)
  }
  const kept = runs({
    world,
    adapters: fakeAdapters((entry) => programs.find((one) => one.name === entry.name)!),
    machine: HERE,
    entries: () => listed,
    scope: runtime.scope("runs"),
    report: (what, error) => reported.push(`${what}: ${String(error)}`),
    under: "/under",
    socket: installUnder("/under").socket,
    helper: HELPER,
    opened: (tendy, _run, running) => {
      if (tendy !== BUILDER && tendy !== OTHER) throw new Error(`opened for ${tendy}`)
      handed.push(running)
      if (reads) void read(running)
    },
  })
  return { runtime, kept, seen, reported, handed }
}

const settle = async (until: () => boolean): Promise<void> => {
  for (let turn = 0; turn < 200 && !until(); turn += 1) await new Promise((resolve) => setTimeout(resolve, 1))
}

describe("runs", () => {
  test("a launch draws the run's credential and folders and starts the helper with the credential in its environment", async () => {
    const fake = fakeWorld(FAKE_START)
    const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, fake.world)
    const { runtime, kept } = composed(fake.world, program, true)
    const launched = await kept.launch({ tendy: BUILDER, worktree: null, skills: [], brief: "build it", route: STAND_IN, home: STAND_IN, resume: null })
    if (launched.kind !== "launched") throw new Error(launched.why)
    const plan = program.launches()[0]!
    const token = plan.mcp.env[TOKEN_VARIABLE]!
    expect([plan.cwd, plan.folder, plan.mcp.command, plan.mcp.args]).toEqual([
      `/under/work/${BUILDER}`,
      `/under/runs/${launched.run}`,
      "/opt/bun",
      ["/next/apps/helper/src/main.ts", "mcp", "--socket", installUnder("/under").socket],
    ])
    expect([token.length, kept.holder(token), plan.guidance.items.at(-1), kept.all().map((run) => [run.tendy, run.ended])]).toEqual([64, BUILDER, "Your brief: build it", [[BUILDER, null]]])
    expect(plan.mcp.args.some((arg) => arg.includes(token))).toBe(false)
    expect(plan.hook).toBeNull()
    await runtime.dispose()
  })

  test("a Tendy told its worktree is launched in it every time, a move between routes stays in it, and the run's own folder stays under Tend's data with no work folder made", async () => {
    const fake = fakeWorld(FAKE_START)
    const worktree = `/worktrees/${BUILDER}`
    await fake.world.files.createDirAll(worktree)
    const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, fake.world)
    const { runtime, kept } = composed(fake.world, program, true)
    const launched = await kept.launch({ tendy: BUILDER, worktree, skills: [], brief: "", route: ONE, home: ONE, resume: null })
    if (launched.kind !== "launched") throw new Error(launched.why)
    await settle(() => kept.live(BUILDER)?.token !== null)
    const moved = await kept.replace(BUILDER, TWO)
    if (moved.kind !== "launched") throw new Error(moved.why)
    await kept.end(BUILDER, { kind: "tend" })
    const again = await kept.launch({ tendy: BUILDER, worktree, skills: [], brief: "", route: ONE, home: ONE, resume: resumeToken("conversation-id-2") })
    if (again.kind !== "launched") throw new Error(again.why)
    expect(program.launches().map((plan) => [plan.cwd, plan.folder])).toEqual([
      [worktree, `/under/runs/${launched.run}`],
      [worktree, `/under/runs/${moved.run}`],
      [worktree, `/under/runs/${again.run}`],
    ])
    expect((await fake.world.files.kind(`/under/work/${BUILDER}`)).kind).toBe("missing")
    await runtime.dispose()
  })

  test("a program with a blocking hook is launched with the helper's hook job, for that program, carrying the run's credential in its environment", async () => {
    const fake = fakeWorld(FAKE_START)
    const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), { ...NONE, blockingHook: true }, fake.world)
    const { runtime, kept } = composed(fake.world, program, true)
    const launched = await kept.launch({ tendy: BUILDER, worktree: null, skills: [], brief: "", route: STAND_IN, home: STAND_IN, resume: null })
    if (launched.kind !== "launched") throw new Error(launched.why)
    const plan = program.launches()[0]!
    const token = plan.mcp.env[TOKEN_VARIABLE]!
    expect(plan.hook).toEqual({ command: "/opt/bun", args: ["/next/apps/helper/src/main.ts", "hook", "--socket", installUnder("/under").socket, "--kind", "claude-code"], env: { [TOKEN_VARIABLE]: token } })
    expect(kept.holder(token)).toBe(BUILDER)
    await runtime.dispose()
  })

  test("a Tendy has one live run: a second launch is refused, and exactly one run was launched", async () => {
    const fake = fakeWorld(FAKE_START)
    const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, fake.world)
    const { runtime, kept } = composed(fake.world, program, true)
    const both = await Promise.all([kept.launch({ tendy: BUILDER, worktree: null, skills: [], brief: "", route: STAND_IN, home: STAND_IN, resume: null }), kept.launch({ tendy: BUILDER, worktree: null, skills: [], brief: "", route: STAND_IN, home: STAND_IN, resume: null })])
    expect([both.map((one) => one.kind).sort(), program.launches().length]).toEqual([["launched", "refused"], 1])
    await runtime.dispose()
  })

  test("the run is handed over once, before any event is read: what is delivered through it reaches the program and its one reader hears it all, the resume token kept on the record", async () => {
    const fake = fakeWorld(FAKE_START)
    const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, fake.world)
    const { runtime, kept, seen, handed } = composed(fake.world, program, true)
    await kept.launch({ tendy: BUILDER, worktree: null, skills: [], brief: "", route: STAND_IN, home: STAND_IN, resume: null })
    program.play([{ kind: "say", text: "on it" }])
    expect([handed.length, await handed[0]!.deliver(prompt("go"))]).toEqual([1, { kind: "taken" }])
    await settle(() => seen.some((event) => event.kind === "turn-ended"))
    expect(program.deliveries().map((one) => one.text)).toEqual(["go"])
    expect(seen.map((event) => event.kind)).toEqual(["launched", "resumable", "turn-started", "item-opened", "text-delta", "item-closed", "turn-ended"])
    expect(kept.all()[0]!.token as string | null).toBe("conversation-id-2")
    await runtime.dispose()
  })

  test("stopping the daemon stops the run: its record says so, its credential opens nothing and nothing more is delivered", async () => {
    const fake = fakeWorld(FAKE_START)
    const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, fake.world)
    const { runtime, kept, handed, seen } = composed(fake.world, program, true)
    await kept.launch({ tendy: BUILDER, worktree: null, skills: [], brief: "", route: STAND_IN, home: STAND_IN, resume: null })
    const token = program.launches()[0]!.mcp.env[TOKEN_VARIABLE]!
    await runtime.dispose()
    await settle(() => seen.some((event) => event.kind === "exited"))
    expect([kept.all()[0]!.ended?.why, kept.holder(token), await handed[0]!.deliver(prompt("late"))]).toEqual([{ kind: "stopped", by: { kind: "tend" } }, null, { kind: "gone" }])
  })

  test("the run ends when its one reader reads the program's exit, and runs takes no event from that reader", async () => {
    const fake = fakeWorld(FAKE_START)
    const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, fake.world)
    const { runtime, kept, handed, seen } = composed(fake.world, program, false)
    await kept.launch({ tendy: BUILDER, worktree: null, skills: [], brief: "", route: STAND_IN, home: STAND_IN, resume: null })
    const token = program.launches()[0]!.mcp.env[TOKEN_VARIABLE]!
    program.play([{ kind: "say", text: "bye" }, { kind: "exit", code: 3 }])
    await handed[0]!.deliver(prompt("go"))
    await new Promise((resolve) => setTimeout(resolve, 5))
    const before = kept.all()[0]!.ended
    for await (const event of handed[0]!.events()) seen.push(event)
    await settle(() => kept.all()[0]!.ended !== null)
    expect(before).toBeNull()
    expect(seen.map((event) => event.kind)).toEqual(["launched", "resumable", "turn-started", "item-opened", "text-delta", "item-closed", "exited"])
    expect([kept.all()[0]!.ended?.why, kept.holder(token)]).toEqual([{ kind: "exited", code: 3 }, null])
    await runtime.dispose()
  })

  test("a launch runs on the route it was given, and the run records it as where the Tendy was started", async () => {
    const fake = fakeWorld(FAKE_START)
    const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, fake.world)
    const { runtime, kept } = composed(fake.world, program, true)
    await kept.launch({ tendy: BUILDER, worktree: null, skills: [], brief: "", route: ONE, home: ONE, resume: null })
    expect([program.launches()[0]!.route, kept.live(BUILDER)?.home, kept.live(BUILDER)?.leftFrom]).toEqual([ONE, ONE, null])
    await runtime.dispose()
  })

  test("a launch that names a conversation resumes it on the route it is given, and keeps the home it names and that it left home", async () => {
    const fake = fakeWorld(FAKE_START)
    const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, fake.world)
    const { runtime, kept } = composed(fake.world, program, true)
    await kept.launch({ tendy: BUILDER, worktree: null, skills: [], brief: "build it", route: TWO, home: ONE, resume: resumeToken("conversation-kept") })
    const plan = program.launches()[0]!
    expect([plan.route, plan.resume, plan.guidance.items.at(-1), kept.live(BUILDER)?.home, kept.live(BUILDER)?.leftFrom]).toEqual([TWO, { kind: "continue", token: resumeToken("conversation-kept") }, "Your brief: build it", ONE, ONE])
    await runtime.dispose()
  })

  test("ending a Tendy's run stops it by the hand that ended it, answers once it has ended, and its credential opens nothing", async () => {
    const fake = fakeWorld(FAKE_START)
    const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, fake.world)
    const { runtime, kept } = composed(fake.world, program, true)
    await kept.launch({ tendy: BUILDER, worktree: null, skills: [], brief: "", route: ONE, home: ONE, resume: null })
    const token = program.launches()[0]!.mcp.env[TOKEN_VARIABLE]!
    await kept.end(BUILDER, { kind: "person" })
    expect([kept.live(BUILDER), kept.all()[0]!.ended?.why, kept.holder(token)]).toEqual([null, { kind: "stopped", by: { kind: "person" } }, null])
    await kept.end(BUILDER, { kind: "person" })
    const again = await kept.launch({ tendy: BUILDER, worktree: null, skills: [], brief: "", route: ONE, home: ONE, resume: null })
    expect(again.kind).toBe("launched")
    await runtime.dispose()
  })

  test("two listed programs of different kinds run two Tendies at once, each launched on its own adapter with its own kind's hook", async () => {
    const fake = fakeWorld(FAKE_START)
    const claude = fakeProgram("claude-code", ProgramName.spelled("work-claude"), { ...NONE, blockingHook: true }, fake.world)
    const pi = fakeProgram("pi", ProgramName.spelled("home-pi"), { ...NONE, blockingHook: true }, fake.world)
    const { runtime, kept } = listing(fake.world, [claude, pi], [fakeEntry(claude, HERE), fakeEntry(pi, HERE)], true)
    const other = OTHER
    const onClaude: Route = { ...STAND_IN, program: claude.name }
    const onPi: Route = { ...STAND_IN, program: pi.name }
    const both = await Promise.all([
      kept.launch({ tendy: BUILDER, worktree: null, skills: [], brief: "", route: onClaude, home: onClaude, resume: null }),
      kept.launch({ tendy: other, worktree: null, skills: [], brief: "", route: onPi, home: onPi, resume: null }),
    ])
    expect(both.map((one) => one.kind)).toEqual(["launched", "launched"])
    expect([claude.launches().map((plan) => plan.hook?.args.at(-1)), pi.launches().map((plan) => plan.hook?.args.at(-1))]).toEqual([["claude-code"], ["pi"]])
    expect(kept.all().map((run) => [run.tendy, run.plan.route.program, run.ended])).toEqual([[BUILDER, claude.name, null], [other, pi.name, null]])
    await runtime.dispose()
  })

  test("a launch on a program that is not listed, turned off or listed for another machine is refused by the program's name and why, and nothing is launched", async () => {
    const fake = fakeWorld(FAKE_START)
    const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, fake.world)
    const off = fakeProgram("claude-code", ProgramName.spelled("resting"), NONE, fake.world)
    const far = fakeProgram("pi", ProgramName.spelled("devbox-pi"), NONE, fake.world)
    const listed = [fakeEntry(program, HERE), { ...fakeEntry(off, HERE), on: false }, fakeEntry(far, "devbox" as MachineId)]
    const { runtime, kept } = listing(fake.world, [program, off, far], listed, true)
    const on = (name: string): Route => ({ ...ONE, program: ProgramName.spelled(name) })
    const refused = await Promise.all(["pi", "resting", "devbox-pi"].map((name) => kept.launch({ tendy: BUILDER, worktree: null, skills: [], brief: "", route: on(name), home: on(name), resume: null })))
    expect(refused).toEqual([
      { kind: "refused", why: "the program pi is not listed: list it under Programs in the garden's settings" },
      { kind: "refused", why: "the program resting is turned off: turn it on under Programs in the garden's settings" },
      { kind: "refused", why: "the program devbox-pi is listed for the machine devbox, not for local, where this Tendy runs" },
    ])
    expect([program.launches().length, off.launches().length, far.launches().length]).toEqual([0, 0, 0])
    await runtime.dispose()
  })

  test("replacing a Tendy's run launches one on the new route resuming the same conversation, ends the old one as replaced and keeps home and the route it left", async () => {
    const fake = fakeWorld(FAKE_START)
    const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, fake.world)
    const { runtime, kept, seen } = composed(fake.world, program, true)
    await kept.launch({ tendy: BUILDER, worktree: null, skills: [], brief: "build it", route: ONE, home: ONE, resume: null })
    await settle(() => kept.live(BUILDER)?.token !== null)
    const first = kept.live(BUILDER)!
    const oldToken = program.launches()[0]!.mcp.env[TOKEN_VARIABLE]!
    const moved = await kept.replace(BUILDER, TWO)
    if (moved.kind !== "launched") throw new Error(moved.why)
    await settle(() => seen.some((event) => event.kind === "exited"))
    const plan = program.launches()[1]!
    const now = kept.live(BUILDER)!
    expect([plan.route, plan.resume, plan.cwd, plan.guidance.items.at(-1)]).toEqual([TWO, { kind: "continue", token: first.token! }, program.launches()[0]!.cwd, "Your brief: build it"])
    expect([now.id, now.home, now.leftFrom, kept.all().find((run) => run.id === first.id)?.ended?.why]).toEqual([moved.run, ONE, ONE, { kind: "replaced", by: moved.run }])
    expect([kept.holder(oldToken), kept.holder(plan.mcp.env[TOKEN_VARIABLE]!)]).toEqual([null, BUILDER])
    const back = await kept.replace(BUILDER, ONE)
    expect([back.kind, kept.live(BUILDER)?.home, kept.live(BUILDER)?.leftFrom]).toEqual(["launched", ONE, null])
    await runtime.dispose()
  })

  test("a replacement that is refused leaves the live run as it was: onto another listed program, or onto its own program once it is turned off", async () => {
    const fake = fakeWorld(FAKE_START)
    const program = fakeProgram("claude-code", ProgramName.spelled("stand-in"), NONE, fake.world)
    const pi = fakeProgram("pi", ProgramName.spelled("home-pi"), NONE, fake.world)
    let listed: readonly ProgramEntry[] = [fakeEntry(program, HERE), fakeEntry(pi, HERE)]
    const runtime = createDaemonRuntime()
    const kept = runs({ world: fake.world, adapters: fakeAdapters((entry) => (entry.name === pi.name ? pi : program)), machine: HERE, entries: () => listed, scope: runtime.scope("runs"), report: () => {}, under: "/under", socket: installUnder("/under").socket, helper: HELPER, opened: (_tendy, _run, running) => {
      void (async () => {
        for await (const event of running.events()) void event
      })()
    } })
    await kept.launch({ tendy: BUILDER, worktree: null, skills: [], brief: "", route: ONE, home: ONE, resume: null })
    await settle(() => kept.live(BUILDER)?.token !== null)
    const before = kept.live(BUILDER)!
    const moved = await kept.replace(BUILDER, { ...TWO, program: pi.name })
    listed = [{ ...fakeEntry(program, HERE), on: false }, fakeEntry(pi, HERE)]
    const turnedOff = await kept.replace(BUILDER, TWO)
    expect([moved, turnedOff, kept.live(BUILDER), program.launches().length, pi.launches().length]).toEqual([
      { kind: "refused", why: `${BUILDER}'s conversation is held by the program stand-in, and Tend does not carry a conversation to another program yet, so it stays on stand-in` },
      { kind: "refused", why: "the program stand-in is turned off: turn it on under Programs in the garden's settings" },
      before,
      1,
      0,
    ])
    expect((await kept.replace(TendyId.spelled("t-nobody"), TWO)).kind).toBe("refused")
    await runtime.dispose()
  })

  test("a program in its own process group is ended with the daemon (R-637)", async () => {
    const world = realWorld()
    const under = await mkdtemp(join(tmpdir(), "tend-runs-"))
    folders.push(under)
    const groups: Group[] = []
    const sleeper: Program = {
      ...fakeProgram("claude-code", ProgramName.spelled("sleeper"), NONE, world),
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
    const kept = runs({ world, adapters: fakeAdapters(() => sleeper), machine: HERE, entries: () => [fakeEntry(sleeper, HERE)], scope: runtime.scope("runs"), report: () => {}, under, socket: installUnder(under).socket, helper: HELPER, opened: (_tendy, _run, running) => {
      void (async () => {
        for await (const event of running.events()) void event
      })()
    } })
    await kept.launch({ tendy: BUILDER, worktree: null, skills: [], brief: "", route: { ...STAND_IN, program: ProgramName.spelled("sleeper") }, home: { ...STAND_IN, program: ProgramName.spelled("sleeper") }, resume: null })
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
