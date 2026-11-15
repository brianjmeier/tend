import { describe, expect, test } from "bun:test"
import { resolve } from "node:path"

import { ModelId } from "../../../protocol/src/index"
import { FAKE_START, fakeWorld, type PipedProgram } from "../../../world/src/fake"
import { realWorld } from "../../../world/src/real"
import { programContract } from "../contract"
import { prompt, tendGuidance, type LaunchPlan, type ProgramEvent, type Route, type Running } from "../index"
import { CLAUDE_CODE, claudeCode } from "./index"
import { lineBytes, lines } from "./lines"

const EXECUTABLE = "/opt/claude/bin/claude"
const SECRET = "0123456789abcdef0123456789abcdef"
const STAND_IN = resolve(import.meta.dir, "../../../../tests/tracer/stand-in.ts")

const route = (model: string): Route => ({ program: CLAUDE_CODE, credential: { kind: "own" }, model: ModelId.spelled(model), effort: null })

const plan = (): LaunchPlan => ({
  cwd: "/work/tendy",
  folder: "/runs/run-1",
  guidance: tendGuidance(),
  skills: [],
  route: route("claude-haiku-5-5"),
  mcp: { command: "/tend/bin/bun", args: ["/tend/helper/main.ts", "mcp", "--socket", "/under/tend.sock"], env: { TEND_TENDY_TOKEN: SECRET } },
  hook: null,
  resume: null,
})

type Bench = {
  readonly running: Running
  readonly events: AsyncIterator<ProgramEvent>
  readonly program: PipedProgram
  readonly written: AsyncIterator<string>
}

const launched = async (): Promise<Bench & { readonly env: Readonly<Record<string, string>>; readonly end: (code: number) => void }> => {
  const w = fakeWorld(FAKE_START)
  for (const [name, value] of [["PATH", "/usr/bin"], ["HOME", "/Users/person"], ["ANTHROPIC_API_KEY", "sk-ant-daemon"], ["TEND_TENDY_TOKEN", "daemon's"]] as const) w.env.set(name, value)
  w.processes.script(EXECUTABLE, { kind: "runs" })
  const launch = await claudeCode(w.world, { executable: EXECUTABLE }).launch(plan(), new AbortController().signal)
  if (launch.kind !== "running") throw new Error(`refused: ${JSON.stringify(launch)}`)
  const program = await w.processes.piped()
  const ran = w.processes.ran()[0]
  if (ran === undefined) throw new Error("nothing ran")
  return {
    running: launch.running,
    events: launch.running.events()[Symbol.asyncIterator](),
    program,
    written: lines(program.sent)[Symbol.asyncIterator](),
    env: Object.fromEntries(ran.env),
    end: (code) => { w.processes.end(program.group, { kind: "code", code }) },
  }
}

const said = (bench: Bench, frame: object): Promise<void> => bench.program.says.write(lineBytes(JSON.stringify(frame)))

const nextEvent = async (bench: Bench): Promise<ProgramEvent> => {
  const got = await bench.events.next()
  if (got.done === true) throw new Error("the events ended")
  return got.value
}

const nextWritten = async (bench: Bench): Promise<unknown> => {
  const got = await bench.written.next()
  if (got.done === true) throw new Error("nothing more was written")
  return JSON.parse(got.value)
}

describe("Claude Code launched through the world", () => {
  test("gets a cut-down environment: what it needs to run and find the person's sign-in, and the plan's own", async () => {
    const bench = await launched()
    expect(bench.env).toEqual({ PATH: "/usr/bin", HOME: "/Users/person", TEND_TENDY_TOKEN: SECRET })
  })

  test("writes a prompt as one line, refuses a second while the turn runs and every mode it does not take", async () => {
    const bench = await launched()
    expect((await nextEvent(bench)).kind).toBe("launched")
    expect(await bench.running.deliver(prompt("put jam on the shelf"))).toEqual({ kind: "taken" })
    expect(await nextWritten(bench)).toEqual({ type: "user", message: { role: "user", content: [{ type: "text", text: "put jam on the shelf" }] } })
    expect(await bench.running.deliver(prompt("again"))).toEqual({ kind: "busy" })
    expect(await bench.running.deliver({ text: "now", mode: "steer", images: [] })).toEqual({ kind: "unsupported", mode: "steer" })
  })

  test("a stop that is never awaited has still been written whole, and its answer accepts it", async () => {
    const bench = await launched()
    await bench.running.deliver(prompt("count to forty"))
    await nextWritten(bench)
    const stopping = bench.running.stop()
    expect(await nextWritten(bench)).toEqual({ type: "control_request", request_id: "tend-stop-1", request: { subtype: "interrupt" } })
    await said(bench, { type: "control_response", response: { subtype: "success", request_id: "tend-stop-1", response: {} } })
    expect(await stopping).toEqual({ kind: "accepted" })
  })

  test("reads the program's lines as events and ends with its exit", async () => {
    const bench = await launched()
    await bench.running.deliver(prompt("hello"))
    await said(bench, { type: "system", subtype: "init", session_id: "conversation-1" })
    await said(bench, { type: "result", subtype: "success", usage: { input_tokens: 1, output_tokens: 2 } })
    await bench.program.says.close()
    const kinds: string[] = []
    let got = await bench.events.next()
    while (got.done !== true && got.value.kind !== "turn-ended") {
      kinds.push(got.value.kind)
      got = await bench.events.next()
    }
    expect(kinds).toEqual(["launched", "resumable", "usage"])
    expect(await bench.running.stop()).toEqual({ kind: "nothing-running" })
    bench.end(3)
    expect(await nextEvent(bench)).toEqual({ kind: "exited", code: 3 })
    expect(await bench.running.deliver(prompt("still there?"))).toEqual({ kind: "gone" })
  })

  test("is missing when the program is not there", async () => {
    const w = fakeWorld(FAKE_START)
    const launch = await claudeCode(w.world, { executable: EXECUTABLE }).launch(plan(), new AbortController().signal)
    expect(launch.kind).toBe("missing")
  })
})

const world = realWorld()

programContract("Claude Code on the stand-in", () => ({
  program: claudeCode(world, { executable: STAND_IN }),
  routes: [route("claude-haiku-5-5"), { ...route("claude-sonnet-5-5"), effort: null }],
  world,
  base: (world.env.var("TMPDIR") ?? "/tmp").replace(/\/+$/, ""),
}))
