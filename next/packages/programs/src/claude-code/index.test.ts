import { describe, expect, test } from "bun:test"
import { resolve } from "node:path"

import { ModelId, SkillName } from "../../../protocol/src/index"
import { FAKE_START, fakeWorld, type FakeWorld, type PipedProgram } from "../../../world/src/fake"
import { realWorld } from "../../../world/src/real"
import { programContract } from "../contract"
import { prompt, tendGuidance, type LaunchPlan, type ProgramEvent, type Route, type Running } from "../index"
import { CLAUDE_CODE, claudeCode } from "./index"
import { lineBytes, lines } from "../lines"
import { installUnder } from "../../../world/src/install"

const EXECUTABLE = "/opt/claude/bin/claude"
const SECRET = "0123456789abcdef0123456789abcdef"
const HOOK = { command: "/tend/bin/bun", args: ["/tend/helper/main.ts", "hook", "--socket", installUnder("/under").socket, "--kind", "claude-code"], env: { TEND_TENDY_TOKEN: SECRET } }
const STAND_IN = resolve(import.meta.dir, "../../../../tests/tracer/stand-in.ts")

const route = (model: string): Route => ({ program: CLAUDE_CODE, credential: { kind: "own" }, model: ModelId.spelled(model), effort: null })

const plan = (): LaunchPlan => ({
  cwd: "/work/tendy",
  folder: "/runs/run-1",
  guidance: tendGuidance(),
  skills: [],
  route: route("claude-haiku-5-5"),
  mcp: { command: "/tend/bin/bun", args: ["/tend/helper/main.ts", "mcp", "--socket", installUnder("/under").socket], env: { TEND_TENDY_TOKEN: SECRET } },
  hook: HOOK,
  resume: null,
})

const printing = (w: FakeWorld, version: string): void => {
  w.processes.scriptArgs(EXECUTABLE, ["--version"], { kind: "ends", output: { exit: { kind: "code", code: 0 }, stdout: new TextEncoder().encode(`${version} (Claude Code)\n`), stderr: new Uint8Array() } })
}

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
  printing(w, "2.1.300")
  const launch = await claudeCode(w.world, { name: CLAUDE_CODE, executable: EXECUTABLE }).launch(plan(), new AbortController().signal)
  if (launch.kind !== "running") throw new Error(`refused: ${JSON.stringify(launch)}`)
  const program = await w.processes.piped()
  const ran = w.processes.ran().find((one) => one.args[0] === "-p")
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

  test("asks Claude Code its version before it starts it, and carries the plan's hook into what it says it launched", async () => {
    const bench = await launched()
    const first = await nextEvent(bench)
    expect(first.kind === "launched" && first.launched.hook).toEqual(HOOK)
  })

  test("a gated launch on a Claude Code older than 2.1.295 is refused naming the version it needs, and the program never starts", async () => {
    const w = fakeWorld(FAKE_START)
    w.processes.script(EXECUTABLE, { kind: "runs" })
    printing(w, "2.1.294")
    const launch = await claudeCode(w.world, { name: CLAUDE_CODE, executable: EXECUTABLE }).launch(plan(), new AbortController().signal)
    expect(launch.kind).toBe("missing")
    expect(launch.kind === "missing" && launch.why).toContain("2.1.295")
    expect(w.processes.ran().map((one) => one.args)).toEqual([["--version"]])
  })

  test("a launch writes nothing into the working folder, the repository or Claude Code's own setup", async () => {
    const w = fakeWorld(FAKE_START)
    w.processes.script(EXECUTABLE, { kind: "runs" })
    printing(w, "2.1.300")
    w.env.set("HOME", "/Users/person")
    for (const folder of ["/work/tendy", "/runs/run-1", "/Users/person/.claude"]) await w.files.createDirAll(folder)
    const launch = await claudeCode(w.world, { name: CLAUDE_CODE, executable: EXECUTABLE }).launch(plan(), new AbortController().signal)
    expect(launch.kind).toBe("running")
    const listed = await Promise.all(["/work/tendy", "/Users/person/.claude"].map((folder) => w.files.list(folder)))
    expect(listed).toEqual([[], []])
  })

  test("a launch with skills writes them as a plugin in the run's folder and points Claude Code at it", async () => {
    const w = fakeWorld(FAKE_START)
    w.processes.script(EXECUTABLE, { kind: "runs" })
    printing(w, "2.1.300")
    const skills = [{ name: SkillName.spelled("gardening"), body: "Tend the garden." }, { name: SkillName.spelled("a.b_c-2"), body: "Second." }]
    const launch = await claudeCode(w.world, { name: CLAUDE_CODE, executable: EXECUTABLE }).launch({ ...plan(), skills }, new AbortController().signal)
    expect(launch.kind).toBe("running")
    const read = async (path: string): Promise<string> => new TextDecoder().decode(await w.files.read(`/runs/run-1/claude-code/${path}`))
    expect([await read(".claude-plugin/plugin.json"), await read("skills/gardening/SKILL.md"), await read("skills/a.b_c-2/SKILL.md")]).toEqual(['{"name":"tend"}', "Tend the garden.", "Second."])
    const args = w.processes.ran().find((one) => one.args[0] === "-p")!.args
    expect(args.slice(args.indexOf("--plugin-dir"), args.indexOf("--plugin-dir") + 2)).toEqual(["--plugin-dir", "/runs/run-1/claude-code"])
  })

  test("a launch with no skills names no plugin folder and writes nothing in the run's folder", async () => {
    const w = fakeWorld(FAKE_START)
    w.processes.script(EXECUTABLE, { kind: "runs" })
    printing(w, "2.1.300")
    await w.files.createDirAll("/runs/run-1")
    const launch = await claudeCode(w.world, { name: CLAUDE_CODE, executable: EXECUTABLE }).launch(plan(), new AbortController().signal)
    expect(launch.kind).toBe("running")
    expect([await w.files.list("/runs/run-1"), w.processes.ran().find((one) => one.args[0] === "-p")!.args.includes("--plugin-dir")]).toEqual([[], false])
  })

  test("skills that cannot be written refuse the launch, naming the file, and the program never starts", async () => {
    const w = fakeWorld(FAKE_START)
    w.processes.script(EXECUTABLE, { kind: "runs" })
    printing(w, "2.1.300")
    await w.files.writeAtomic("/runs/run-1/claude-code", new TextEncoder().encode("in the way"))
    const launch = await claudeCode(w.world, { name: CLAUDE_CODE, executable: EXECUTABLE }).launch({ ...plan(), skills: [{ name: SkillName.spelled("gardening"), body: "Tend the garden." }] }, new AbortController().signal)
    expect([launch.kind, launch.kind === "missing" && launch.why.includes("/runs/run-1/claude-code/")]).toEqual(["missing", true])
    expect(w.processes.ran().some((one) => one.args[0] === "-p")).toBe(false)
  })

  test("reads each of Claude Code's own calls for the gate", () => {
    const program = claudeCode(fakeWorld(FAKE_START).world, { name: CLAUDE_CODE, executable: EXECUTABLE })
    expect([
      program.ownCall("Bash", { command: "bun test" }),
      program.ownCall("Grep", { pattern: "x" }),
      program.ownCall("WebSearch", { query: "bun hooks" }),
      program.ownCall("mcp__github__get_issue", { number: 1 }),
    ]).toEqual([
      { kind: "command", line: "bun test" },
      { kind: "tool", call: "read", subject: "." },
      { kind: "tool", call: "web", subject: "bun hooks" },
      { kind: "tool", call: "mcp", subject: 'mcp__github__get_issue {"number":1}' },
    ])
  })

  test("is missing when the program is not there", async () => {
    const w = fakeWorld(FAKE_START)
    const launch = await claudeCode(w.world, { name: CLAUDE_CODE, executable: EXECUTABLE }).launch(plan(), new AbortController().signal)
    expect(launch.kind).toBe("missing")
  })
})

const world = realWorld()

programContract("Claude Code on the stand-in", () => ({
  program: claudeCode(world, { name: CLAUDE_CODE, executable: STAND_IN }),
  routes: [route("claude-haiku-5-5"), { ...route("claude-sonnet-5-5"), effort: null }],
  world,
  base: (world.env.var("TMPDIR") ?? "/tmp").replace(/\/+$/, ""),
}))
