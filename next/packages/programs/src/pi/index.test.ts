import { describe, expect, test } from "bun:test"
import { resolve } from "node:path"

import { SkillName, type Skill } from "../../../protocol/src/index"
import { FAKE_START, fakeWorld, type FakeWorld, type PipedProgram } from "../../../world/src/fake"
import { realWorld } from "../../../world/src/real"
import { lineBytes, lines } from "../lines"
import { programContract } from "../contract"
import { CredentialName, Effort, prompt, resumeToken, tendGuidance, type Delivery, type LaunchPlan, type ProgramEvent, type Route, type Running } from "../index"
import { PI, pi } from "./index"
import { addOn, TAG_VARIABLE } from "./launch"
import { installUnder } from "../../../world/src/install"

const EXECUTABLE = "/opt/pi/bin/pi"
const SECRET = "0123456789abcdef0123456789abcdef"
const STAND_IN = resolve(import.meta.dir, "stand-in.ts")
const PROCESSING = "Agent is already processing. Specify streamingBehavior ('steer' or 'followUp') to queue the message."

const HOOK = { command: "/tend/bin/bun", args: ["/tend/helper/main.ts", "hook", "--socket", installUnder("/under").socket, "--kind", "pi"], env: { TEND_HOOK_ONLY: "hook's own" } }

const route = (effort: string): Route => ({ program: PI, credential: { kind: "own" }, model: null, effort: Effort.spelled(effort) })

const skill = (name: string): Skill => ({ name: SkillName.spelled(name), body: `---\nname: ${name}\n---\nRead it all.` })

const plan = (change: Partial<LaunchPlan>): LaunchPlan => ({
  cwd: "/work/tendy",
  folder: "/runs/run-1",
  guidance: tendGuidance(),
  skills: [skill("review")],
  route: route("high"),
  mcp: { command: "/tend/bin/bun", args: ["/tend/helper/main.ts", "mcp", "--socket", installUnder("/under").socket], env: { TEND_TENDY_TOKEN: SECRET } },
  hook: HOOK,
  resume: null,
  ...change,
})

type Bench = {
  readonly w: FakeWorld
  readonly running: Running
  readonly events: AsyncIterator<ProgramEvent>
  readonly program: PipedProgram
  readonly written: AsyncIterator<string>
  readonly args: readonly string[]
  readonly env: Readonly<Record<string, string>>
}

const PASSES = ["PATH", "HOME", "HTTPS_PROXY", TAG_VARIABLE, "TEND_TENDY_TOKEN"]

const fake = (): FakeWorld => {
  const w = fakeWorld(FAKE_START)
  for (const [name, value] of [["PATH", "/usr/bin"], ["HOME", "/Users/ana"], ["HTTPS_PROXY", "http://proxy.example:3128"], [TAG_VARIABLE, "the-daemon's-own"], ["TEND_TENDY_TOKEN", "the-daemon's-own"], ["GITHUB_TOKEN", "not-named-for-pi"]] as const) w.env.set(name, value)
  w.processes.script(EXECUTABLE, { kind: "runs" })
  return w
}

const launchedOn = async (w: FakeWorld, launching: LaunchPlan): Promise<Bench> => {
  const launch = await pi(w.world, { name: PI, executable: EXECUTABLE, homes: "/homes", passes: PASSES }).launch(launching, new AbortController().signal)
  if (launch.kind !== "running") throw new Error(`refused: ${JSON.stringify(launch)}`)
  const program = await w.processes.piped()
  const ran = w.processes.ran().at(-1)
  if (ran === undefined) throw new Error("nothing ran")
  return {
    w,
    running: launch.running,
    events: launch.running.events()[Symbol.asyncIterator](),
    program,
    written: lines(program.sent)[Symbol.asyncIterator](),
    args: ran.args,
    env: Object.fromEntries(ran.env),
  }
}

const launched = (launching: LaunchPlan = plan({})): Promise<Bench> => launchedOn(fake(), launching)

const flag = (args: readonly string[], name: string): readonly string[] => args.flatMap((arg, at) => (arg === name ? [args[at + 1] ?? ""] : []))

const said = (bench: Bench, frame: object): Promise<void> => bench.program.says.write(lineBytes(JSON.stringify(frame)))

const nextEvent = async (bench: Bench): Promise<ProgramEvent> => {
  const got = await bench.events.next()
  if (got.done === true) throw new Error("the events ended")
  return got.value
}

const until = async (bench: Bench, kind: ProgramEvent["kind"]): Promise<void> => {
  while ((await nextEvent(bench)).kind !== kind) {}
}

const nextWritten = async (bench: Bench): Promise<{ readonly [key: string]: unknown }> => {
  const got = await bench.written.next()
  if (got.done === true) throw new Error("nothing more was written")
  return JSON.parse(got.value)
}

const answered = async (bench: Bench, error: string | null): Promise<{ readonly [key: string]: unknown }> => {
  const command = await nextWritten(bench)
  const refusal = error === null ? {} : { error }
  await said(bench, { id: command.id, type: "response", command: command.type, success: error === null, ...refusal })
  return command
}

const delivered = async (bench: Bench, delivery: Delivery, error: string | null) => {
  const [answer, command] = await Promise.all([bench.running.deliver(delivery), answered(bench, error)])
  return { answer, command }
}

const words = (text: string, mode: Delivery["mode"]): Delivery => ({ text, mode, images: [] })

describe("Pi launched through the world", () => {
  test("runs over rpc in the working folder, Tend's guidance in its system prompt naming where the tools are, its route as flags", async () => {
    const bench = await launched(plan({ route: { ...route("high"), model: null } }))
    expect(flag(bench.args, "--mode")).toEqual(["rpc"])
    const system = flag(bench.args, "--append-system-prompt")[0] ?? ""
    for (const item of tendGuidance().items) expect(system).toContain(item)
    expect(system).toMatch(/`mcp__tend_[0-9a-f]{16}__<tool>`/)
    expect(flag(bench.args, "--thinking")).toEqual(["high"])
    expect(flag(bench.args, "--model")).toEqual([])
    expect(bench.w.processes.ran()[0]?.cwd).toBe("/work/tendy")
  })

  test("its first events say what was launched and the conversation it opens, the one named on its command line", async () => {
    const bench = await launched()
    const first = await nextEvent(bench)
    if (first.kind !== "launched") throw new Error(`not launched first: ${JSON.stringify(first)}`)
    expect(first.launched.hook).toEqual(HOOK)
    expect(first.launched.mcp).toEqual(plan({}).mcp)
    expect(first.launched.guidance).toContain(first.launched.toolsAt)
    expect(await nextEvent(bench)).toEqual({ kind: "resumable", token: resumeToken(flag(bench.args, "--session-id")[0] ?? "") })
  })

  test("a resume opens the same conversation and a fork opens a new one from it", async () => {
    const resumed = await launched(plan({ resume: { kind: "continue", token: resumeToken("earlier") } }))
    expect([flag(resumed.args, "--session-id"), flag(resumed.args, "--fork")]).toEqual([["earlier"], []])
    const forked = await launched(plan({ resume: { kind: "fork", token: resumeToken("earlier") } }))
    expect(flag(forked.args, "--fork")).toEqual(["earlier"])
    expect(flag(forked.args, "--session-id")).not.toEqual(["earlier"])
  })

  test("gets only the daemon's variables named for it, which Pi's providers sign in from, with the server's and the hook's own over them and only the plan's key tag", async () => {
    const own = await launched()
    expect(own.env).toEqual({ PATH: "/usr/bin", HOME: "/Users/ana", HTTPS_PROXY: "http://proxy.example:3128", TEND_TENDY_TOKEN: SECRET, TEND_HOOK_ONLY: "hook's own" })
    const tagged = await launched(plan({ route: { ...route("high"), credential: { kind: "tag", name: CredentialName.spelled("work") } } }))
    expect(tagged.env[TAG_VARIABLE]).toBe("work")
  })

  test("is missing when the program is not there", async () => {
    const launch = await pi(fakeWorld(FAKE_START).world, { name: PI, executable: EXECUTABLE, homes: "/homes", passes: PASSES }).launch(plan({}), new AbortController().signal)
    expect(launch.kind).toBe("missing")
  })
})

describe("what a launch writes", () => {
  test("goes only into the run's own folder, cleared first: Tend's add-on, loaded by absolute path, and each skill one folder deep under its name", async () => {
    const w = fake()
    await w.files.writeAtomic("/runs/run-1/skills/stale/SKILL.md", new TextEncoder().encode("left by an earlier launch"))
    const bench = await launchedOn(w, plan({ skills: [skill("review"), skill("a.b_c-2")] }))
    expect(await w.files.list("/")).toEqual(["//runs"])
    expect(await w.files.list("/runs/run-1")).toEqual(["/runs/run-1/skills", "/runs/run-1/tend.ts"])
    expect(await w.files.list("/runs/run-1/skills")).toEqual(["/runs/run-1/skills/a.b_c-2", "/runs/run-1/skills/review"])
    expect(new TextDecoder().decode(await w.files.read("/runs/run-1/skills/review/SKILL.md"))).toBe(skill("review").body)
    expect(flag(bench.args, "--extension")).toEqual(["/runs/run-1/tend.ts"])
    expect(flag(bench.args, "--skill")).toEqual(["/runs/run-1/skills/review", "/runs/run-1/skills/a.b_c-2"])
  })

  test("no name that is not one lowercase segment becomes a skill a plan carries", () => {
    for (const name of ["../escape", "/etc", "a/b", "..", ".hidden", "Review", ""]) expect([name, SkillName.parse(name).kind]).toEqual([name, "refused"])
  })

  test("never follows a run's folder that is a link out of it", async () => {
    const w = fake()
    await w.files.writeAtomic("/elsewhere/kept", new TextEncoder().encode("not Tend's"))
    await w.files.symlink("/elsewhere", "/runs/run-1")
    await launchedOn(w, plan({}))
    expect(await w.files.list("/elsewhere")).toEqual(["/elsewhere/kept"])
    expect(await w.files.kind("/runs/run-1")).toEqual({ kind: "folder" })
  })

  test("is refused before anything is written or run when the plan carries no hook, a relative or overlapping folder, or a server or hook not named by absolute path", async () => {
    const refused: readonly Partial<LaunchPlan>[] = [
      { hook: null },
      { hook: { ...HOOK, command: "bun" } },
      { folder: "runs/run-1" },
      { folder: "/" },
      { folder: "/work/tendy/.tend" },
      { cwd: "/runs/run-1/work" },
      { folder: "/data/../work/tendy" },
      { mcp: { ...plan({}).mcp, command: "bun" } },
    ]
    for (const change of refused) {
      const w = fake()
      const launch = await pi(w.world, { name: PI, executable: EXECUTABLE, homes: "/homes", passes: PASSES }).launch(plan(change), new AbortController().signal)
      expect([change, launch.kind]).toEqual([change, "invalid"])
      expect(w.processes.ran()).toEqual([])
      expect(await w.files.list("/").catch(() => [])).toEqual([])
    }
  })

  test("Tend's tools reach Pi only as the plan's stdio MCP server, registered by the add-on, whose secret and the hook's are never an argument or written", async () => {
    const bench = await launched(plan({ hook: { ...HOOK, env: { TEND_TENDY_TOKEN: SECRET } } }))
    expect(bench.args.join("\n")).not.toContain(SECRET)
    const source = new TextDecoder().decode(await bench.w.files.read("/runs/run-1/tend.ts"))
    expect(source).not.toContain(SECRET)
    expect(source.match(/^import .*$/gm)).toEqual(['import { spawn } from "node:child_process"'])
    expect(source).not.toContain("registerTool")
    expect(bench.env.TEND_TENDY_TOKEN).toBe(SECRET)
  })
})

describe("an account home", () => {
  test("runs Pi in that home with the person's setup linked in, but for the account's own sign-in and conversations, and an entry the home holds stays its own", async () => {
    const w = fake()
    const write = (path: string): Promise<void> => w.files.writeAtomic(path, new TextEncoder().encode("ana's"))
    for (const entry of ["settings.json", "models.json", "auth.json", "sessions/1.jsonl"]) await write(`/Users/ana/.pi/agent/${entry}`)
    await w.files.writeAtomic("/homes/chatgpt/models.json", new TextEncoder().encode("the account's"))
    const bench = await launchedOn(w, plan({ route: { ...route("high"), credential: { kind: "home", name: CredentialName.spelled("chatgpt") } } }))
    expect(bench.env.PI_CODING_AGENT_DIR).toBe("/homes/chatgpt")
    expect(await w.files.kind("/homes/chatgpt/settings.json")).toEqual({ kind: "symlink", to: "/Users/ana/.pi/agent/settings.json" })
    expect(await w.files.kind("/homes/chatgpt/models.json")).toEqual({ kind: "file" })
    expect(await w.files.kind("/homes/chatgpt/auth.json")).toEqual({ kind: "missing" })
    expect(await w.files.kind("/homes/chatgpt/sessions")).toEqual({ kind: "missing" })
  })
})

describe("words delivered to a running Pi", () => {
  test("a prompt waits on Pi's answer to its id; mid-turn a prompt is busy, a steer and a follow-up go to the turn, and a queue is not taken", async () => {
    const bench = await launched()
    const first = await delivered(bench, prompt("go"), null)
    expect([first.answer, first.command.type, first.command.message, first.command.id]).toEqual([{ kind: "taken" }, "prompt", "go", "tend-1"])
    expect(await bench.running.deliver(prompt("again"))).toEqual({ kind: "busy" })
    expect(await bench.running.deliver(words("later", "queue"))).toEqual({ kind: "unsupported", mode: "queue" })
    expect(await bench.running.deliver(words("and this", "steer"))).toEqual({ kind: "taken" })
    expect((await nextWritten(bench)).type).toBe("steer")
    expect(await bench.running.deliver(words("then", "followUp"))).toEqual({ kind: "taken" })
    expect((await nextWritten(bench)).type).toBe("follow_up")
  })

  test("between turns a steer or a follow-up starts a turn as a prompt", async () => {
    const bench = await launched()
    const steered = await delivered(bench, words("now", "steer"), null)
    expect([steered.answer, steered.command.type]).toEqual([{ kind: "taken" }, "prompt"])
  })

  test("Pi's already-processing refusal is busy, and the prompt is taken again once the turn ends", async () => {
    const bench = await launched()
    expect((await delivered(bench, prompt("go"), PROCESSING)).answer).toEqual({ kind: "busy" })
    await said(bench, { type: "agent_settled", aborted: false })
    await until(bench, "turn-ended")
    const again = await delivered(bench, prompt("go"), null)
    expect([again.answer, again.command.type, again.command.message]).toEqual([{ kind: "taken" }, "prompt", "go"])
  })

  test("a prompt Pi refuses for any other reason comes back in Pi's words, and the next is taken", async () => {
    const bench = await launched()
    expect((await delivered(bench, prompt("go"), "No model selected")).answer).toEqual({ kind: "refused", why: "No model selected" })
    expect((await delivered(bench, prompt("go"), null)).answer).toEqual({ kind: "taken" })
  })

  test("an image goes in the command's images field", async () => {
    const bench = await launched()
    const image = { mimeType: "image/png", base64: "AQID", pathLine: "[saved]" }
    const { command } = await delivered(bench, { text: "look", mode: "prompt", images: [image] }, null)
    expect(command.images).toEqual([{ type: "image", data: "AQID", mimeType: "image/png" }])
  })
})

describe("a stop", () => {
  test("between turns says nothing was running; mid-turn it aborts, and Pi's refusal comes back in its words", async () => {
    const bench = await launched()
    expect(await bench.running.stop()).toEqual({ kind: "nothing-running" })
    await delivered(bench, prompt("go"), null)
    const [accepted, abort] = await Promise.all([bench.running.stop(), answered(bench, null)])
    expect([accepted, abort.type]).toEqual([{ kind: "accepted" }, "abort"])
    const [refused] = await Promise.all([bench.running.stop(), answered(bench, "nothing to abort")])
    expect(refused).toEqual({ kind: "refused", why: "Pi would not abort its turn: nothing to abort" })
  })

  test("that is never awaited has still been written whole", async () => {
    const bench = await launched()
    await delivered(bench, prompt("go"), null)
    void bench.running.stop()
    expect(await nextWritten(bench)).toEqual({ type: "abort", id: "tend-2" })
  })
})

describe("a Pi that ends", () => {
  test("has exited with its code, answers no stop it was waiting on, and takes nothing more", async () => {
    const bench = await launched()
    await delivered(bench, prompt("go"), null)
    const stopping = bench.running.stop()
    await nextWritten(bench)
    await bench.program.says.close()
    bench.w.processes.end(bench.program.group, { kind: "code", code: 3 })
    expect(await stopping).toEqual({ kind: "nothing-running" })
    await until(bench, "exited")
    expect(await bench.running.deliver(prompt("hello?"))).toEqual({ kind: "gone" })
    expect(await bench.running.stop()).toEqual({ kind: "nothing-running" })
  })
})

describe("Tend's add-on, loaded as Pi loads it", () => {
  test("registers the plan's server as stdio under the launch's name, its env read from Pi's own environment, and holds tool calls, and nothing else", async () => {
    const world = realWorld()
    const folder = `${(world.env.var("TMPDIR") ?? "/tmp").replace(/\/+$/, "")}/tend-pi-add-on-${world.ids.mint()}`
    const path = `${folder}/tend.ts`
    const reached: string[] = []
    const registered: unknown[] = []
    const api = new Proxy({}, {
      get: (_, name) => {
        reached.push(String(name))
        return (...args: unknown[]) => { registered.push(args) }
      },
    })
    try {
      await world.files.writeAtomic(path, new TextEncoder().encode(addOn("tend_00112233445566ff", { command: "/tend/bin/bun", args: ["mcp"], env: { TEND_PI_ADD_ON_UNSET: SECRET } }, HOOK, 1000)))
      const loaded = (await import(path)) as { readonly default: (pi: unknown) => void }
      loaded.default(api)
    } finally {
      await world.files.remove(folder)
    }
    expect(reached).toEqual(["registerMcpServer", "on"])
    expect(registered[0]).toEqual(["tend_00112233445566ff", { command: "/tend/bin/bun", args: ["mcp"], env: { TEND_PI_ADD_ON_UNSET: "" }, exposure: "direct" }])
    expect((registered[1] as readonly unknown[])[0]).toBe("tool_call")
  })
})

const world = realWorld()

programContract("Pi on the stand-in", () => ({
  program: pi(world, { name: PI, executable: STAND_IN, homes: "/nonexistent/tend-homes", passes: ["PATH", "HOME"] }),
  routes: [route("low"), route("high")],
  world,
  base: (world.env.var("TMPDIR") ?? "/tmp").replace(/\/+$/, ""),
}))
