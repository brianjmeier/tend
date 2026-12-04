import { describe, expect, test } from "bun:test"
import { rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { resolve } from "node:path"

import { ModelId, SkillName, type Skill } from "../../../protocol/src/index"
import { FAKE_START, fakeWorld, type FakeWorld, type PipedProgram } from "../../../world/src/fake"
import type { Output } from "../../../world/src/index"
import { installUnder } from "../../../world/src/install"
import { realWorld } from "../../../world/src/real"
import { programContract } from "../contract"
import { askedId, CredentialName, Effort, prompt, type Asked, resumeToken, tendGuidance, type Delivery, type LaunchPlan, type ProgramEvent, type Route, type Running } from "../index"
import { lineBytes, lines } from "../lines"
import { MODELS_BYTES_AT_MOST, MODELS_WITHIN_MS, UNSAID } from "../models"
import { hookAnswer, hookBlocked } from "./hook"
import { CODEX, codex } from "./index"
import { ASK_PATIENCE_MS, NO_TURN_TO_STEER } from "./running"

type Fields = { readonly [key: string]: unknown }

const EXECUTABLE = "/opt/codex/bin/codex"
const BUN = "/tend/bin/bun"
const SECRET = "0123456789abcdef0123456789abcdef"
const STAND_IN = resolve(import.meta.dir, "stand-in.ts")
const HOOK = { command: BUN, args: ["/tend/helper/main.ts", "hook", "--socket", installUnder("/under").socket, "--kind", "codex"], env: { TEND_TENDY_TOKEN: SECRET } }
const GUARD_CONFIG = { approval_policy: "on-request", approvals_reviewer: "user", sandbox_mode: "read-only" } as const
const GUARD_ARGS = ["-c", 'approval_policy="on-request"', "-c", 'approvals_reviewer="user"', "-c", 'sandbox_mode="read-only"']

const route = (effort: string | null): Route => ({ program: CODEX, credential: { kind: "own" }, model: ModelId.spelled("stand-in-large"), effort: effort === null ? null : Effort.spelled(effort) })

const skill = (name: string): Skill => ({ name: SkillName.spelled(name), body: `---\nname: ${name}\n---\nRead it all.` })

const plan = (change: Partial<LaunchPlan>): LaunchPlan => ({
  cwd: "/work/tendy",
  folder: "/runs/run-1",
  guidance: tendGuidance({ tools: ["files.give"], opening: { kind: "none" }, skills: [] }),
  skills: [skill("review")],
  route: route("high"),
  mcp: { command: BUN, args: ["/tend/helper/main.ts", "mcp", "--socket", installUnder("/under").socket], env: { TEND_TENDY_TOKEN: SECRET } },
  hook: HOOK,
  resume: null,
  programTools: "all",
  ...change,
})

const fake = (): FakeWorld => {
  const w = fakeWorld(FAKE_START)
  const env = [["PATH", "/usr/bin"], ["HOME", "/Users/ana"], ["OPENAI_API_KEY", "the-person's-key"], ["GITHUB_TOKEN", "not-named-for-codex"]] as const
  for (const [name, value] of env) w.env.set(name, value)
  w.processes.script(EXECUTABLE, { kind: "runs" })
  return w
}

type Reply = { readonly result: Fields } | { readonly error: { readonly code: number; readonly message: string } } | null

const HANDSHAKE: Readonly<Record<string, (params: Fields) => Reply>> = {
  initialize: () => ({ result: { userAgent: "codex_cli_rs/0.200.0 (test) tend", codexHome: "/Users/ana/.codex" } }),
  "skills/extraRoots/set": () => ({ result: {} }),
  "config/read": () => ({ result: { config: { ...GUARD_CONFIG, model: "stand-in-large", developer_instructions: "Keep answers short." } } }),
  "thread/start": () => ({ result: { thread: { id: "thr_1" } } }),
  "thread/resume": (params) => ({ result: { thread: { id: params.threadId } } }),
  "turn/start": () => ({ result: { turn: { id: "turn_1", status: "inProgress" } } }),
  "turn/steer": (params) => ({ result: { turnId: params.expectedTurnId } }),
  "turn/interrupt": () => ({ result: {} }),
}

type Talk = {
  readonly sent: Fields[]
  readonly program: PipedProgram
  sentWith(match: (frame: Fields) => boolean): Promise<Fields>
  say(frame: Fields): Promise<void>
}

const talking = (program: PipedProgram, answers: Readonly<Record<string, (params: Fields) => Reply>>): Talk => {
  const sent: Fields[] = []
  const taken = new Set<Fields>()
  const waiters: (() => void)[] = []
  const say = (frame: Fields): Promise<void> => program.says.write(lineBytes(JSON.stringify(frame)))
  void (async () => {
    for await (const line of lines(program.sent)) {
      const frame = JSON.parse(line) as Fields
      sent.push(frame)
      for (const woken of waiters.splice(0)) woken()
      const method = typeof frame.method === "string" ? frame.method : null
      const answer = method !== null && Object.hasOwn(frame, "id") && Object.hasOwn(answers, method) ? answers[method]!((frame.params ?? {}) as Fields) : null
      if (answer !== null) await say({ id: frame.id, ...answer })
    }
  })().catch(() => null)
  const sentWith = async (match: (frame: Fields) => boolean): Promise<Fields> => {
    for (;;) {
      const found = sent.find((frame) => !taken.has(frame) && match(frame))
      if (found !== undefined) {
        taken.add(found)
        return found
      }
      await new Promise<void>((resolve) => { waiters.push(resolve) })
    }
  }
  return { sent, program, sentWith, say }
}

type Bench = {
  readonly w: FakeWorld
  readonly running: Running
  readonly events: AsyncIterator<ProgramEvent>
  readonly talk: Talk
  readonly args: readonly string[]
  readonly env: Readonly<Record<string, string>>
}

const opening = async (w: FakeWorld, launching: LaunchPlan, answers: Readonly<Record<string, (params: Fields) => Reply>> = HANDSHAKE) => {
  const launch = codex(w.world, { name: CODEX, executable: EXECUTABLE, homes: "/homes" }).launch(launching, new AbortController().signal)
  const talk = talking(await w.processes.piped(), answers)
  return { launch: await launch, talk }
}

const launchedOn = async (w: FakeWorld, launching: LaunchPlan = plan({}), answers: Readonly<Record<string, (params: Fields) => Reply>> = HANDSHAKE): Promise<Bench> => {
  const { launch, talk } = await opening(w, launching, answers)
  if (launch.kind !== "running") throw new Error(`refused: ${JSON.stringify(launch)}`)
  const ran = w.processes.ran().filter((one) => one.program === EXECUTABLE).at(-1)!
  return { w, running: launch.running, events: launch.running.events()[Symbol.asyncIterator](), talk, args: ran.args, env: Object.fromEntries(ran.env) }
}

const launched = (launching: LaunchPlan = plan({})): Promise<Bench> => launchedOn(fake(), launching)

const nextEvent = async (bench: Bench): Promise<ProgramEvent> => {
  const got = await bench.events.next()
  if (got.done === true) throw new Error("the events ended")
  return got.value
}

const until = async (bench: Bench, kind: ProgramEvent["kind"]): Promise<void> => {
  while ((await nextEvent(bench)).kind !== kind) {}
}

const settled = async (done: () => boolean): Promise<void> => {
  while (!done()) await new Promise<void>((resolve) => { setImmediate(resolve) })
}

const methods = (talk: Talk): readonly unknown[] => talk.sent.filter((frame) => typeof frame.method === "string").map((frame) => frame.method)

const said = (stdout: string, code = 0): Output => ({ exit: { kind: "code", code }, stdout: new TextEncoder().encode(stdout), stderr: new Uint8Array() })

const words = (text: string, mode: Delivery["mode"]): Delivery => ({ text, mode, attachments: [] })

describe("Codex launched through the world", () => {
  test("runs as an app server in the working folder, Tend's MCP server named in -c overrides by its environment's names only, then the process-wide guard", async () => {
    const bench = await launched()
    const server = /^mcp_servers\.(tend_[0-9a-f]{16})\.command=/.exec(bench.args[2] ?? "")?.[1] ?? ""
    expect(bench.args).toEqual([
      "app-server",
      "-c",
      `mcp_servers.${server}.command="${BUN}"`,
      "-c",
      `mcp_servers.${server}.args=${JSON.stringify(plan({}).mcp.args)}`,
      "-c",
      `mcp_servers.${server}.env_vars=["TEND_TENDY_TOKEN"]`,
      ...GUARD_ARGS,
    ])
    expect(bench.args.join("\n")).not.toContain(SECRET)
    expect(bench.w.processes.ran()[0]?.cwd).toBe("/work/tendy")
  })

  test("every launch carries the process-wide guard, so a thread Codex opens without Tend's own gate is still read-only and asks Tend, not a reviewer the person's config names, before anything else; approval_policy=\"untrusted\" is not among them, since Codex refuses to load it", async () => {
    const plans = [plan({}), plan({ resume: { kind: "continue", token: resumeToken("thr_earlier") } }), plan({ programTools: "none" }), plan({ skills: [] }), plan({ route: { ...route("high"), credential: { kind: "home", name: CredentialName.spelled("work") } } })]
    for (const each of plans) {
      const args = (await launched(each)).args
      expect([each, GUARD_ARGS.every((arg, at) => at % 2 === 0 ? arg === "-c" : args.includes(arg))]).toEqual([each, true])
      expect(args).not.toContain('approval_policy="untrusted"')
    }
  })

  test("is refused in words, before any thread is opened, when the configuration Codex says it runs is looser than the guard Tend set", async () => {
    const looser = { approval_policy: "never", approvals_reviewer: "auto_review", sandbox_mode: "workspace-write" }
    for (const [key, value] of Object.entries(looser)) {
      const read = { ...HANDSHAKE, "config/read": () => ({ result: { config: { ...GUARD_CONFIG, developer_instructions: "Keep answers short.", [key]: value } } }) }
      const opened = await opening(fake(), plan({}), read)
      expect(opened.launch).toEqual({ kind: "missing", why: `Codex 0.200.0 runs looser than Tend's gate, so Tend did not start it: ${key} is ${JSON.stringify(value)}, not ${JSON.stringify(GUARD_CONFIG[key as keyof typeof GUARD_CONFIG])}` })
      expect(methods(opened.talk)).not.toContain("thread/start")
    }
  })

  test("gets only the daemon's variables the entry names and the MCP server's own, never the hook's", async () => {
    const bench = await launchedOn(fake(), plan({ hook: { ...HOOK, env: { TEND_TENDY_TOKEN: SECRET, TEND_HOOK_ONLY: "hook's own" } } }))
    expect(bench.env).toEqual({ PATH: "/usr/bin", HOME: "/Users/ana", OPENAI_API_KEY: "the-person's-key", GITHUB_TOKEN: "not-named-for-codex", TEND_TENDY_TOKEN: SECRET })
  })

  test("opens its thread inside the launch: initialize, initialized, the skills' folder, its config, then a thread whose instructions are the person's then Tend's guidance", async () => {
    const bench = await launched()
    expect(methods(bench.talk)).toEqual(["initialize", "initialized", "skills/extraRoots/set", "config/read", "thread/start"])
    expect(bench.talk.sent[0]?.params).toEqual({ clientInfo: { name: "tend", title: "Tend", version: "0" }, capabilities: {} })
    expect(bench.talk.sent[2]?.params).toEqual({ extraRoots: ["/runs/run-1/skills"] })
    expect(bench.talk.sent[3]?.params).toEqual({ cwd: "." })
    const started = (bench.talk.sent[4]?.params ?? {}) as Fields
    expect(Object.keys(started).sort()).toEqual(["approvalPolicy", "approvalsReviewer", "developerInstructions", "model", "sandbox"])
    expect(started.model).toBe("stand-in-large")
    const instructions = String(started.developerInstructions)
    expect(instructions.startsWith("Keep answers short.\n\n")).toBe(true)
    for (const item of tendGuidance({ tools: ["files.give"], opening: { kind: "none" }, skills: [] }).items) expect(instructions).toContain(item)
    expect(instructions).toMatch(/`mcp__tend_[0-9a-f]{16}__<tool>`/)
  })

  test("its first events say what was launched and then the thread it opened", async () => {
    const bench = await launched()
    const first = await nextEvent(bench)
    if (first.kind !== "launched") throw new Error(`not launched first: ${JSON.stringify(first)}`)
    expect([first.launched.hook, first.launched.mcp]).toEqual([HOOK, plan({}).mcp])
    expect(first.launched.guidance).toContain(first.launched.toolsAt)
    expect(await nextEvent(bench)).toEqual({ kind: "resumable", token: resumeToken("thr_1") })
  })

  test("a plan with no skills sets no skills folder", async () => {
    const bench = await launched(plan({ skills: [] }))
    expect(methods(bench.talk)).toEqual(["initialize", "initialized", "config/read", "thread/start"])
  })

  test("gates its thread by its own asks for every command that is not a known-safe read, each ask to Tend and not to Codex's own reviewer the person's config may name, in a read-only sandbox, on a new thread and a resumed one alike", async () => {
    const gate = { approvalPolicy: "untrusted", approvalsReviewer: "user", sandbox: "read-only" }
    for (const resume of [null, { kind: "continue", token: resumeToken("thr_earlier") }] as const) {
      const params = (await launched(plan({ resume }))).talk.sent.at(-1)?.params as Fields
      expect([resume, params.approvalPolicy, params.approvalsReviewer, params.sandbox]).toEqual([resume, ...Object.values(gate)])
    }
  })

  test("a resume reopens the conversation it names", async () => {
    const bench = await launched(plan({ resume: { kind: "continue", token: resumeToken("thr_earlier") } }))
    expect(methods(bench.talk).at(-1)).toBe("thread/resume")
    expect((bench.talk.sent.at(-1)?.params as Fields).threadId).toBe("thr_earlier")
    await nextEvent(bench)
    expect(await nextEvent(bench)).toEqual({ kind: "resumable", token: resumeToken("thr_earlier") })
  })

  test("a resume Codex refuses is a launch refusal, never a new thread, and the program is ended", async () => {
    const w = fake()
    const refusing = { ...HANDSHAKE, "thread/resume": () => ({ error: { code: -32600, message: "no rollout found for thread id thr_lost" } }) }
    const { launch, talk } = await opening(w, plan({ resume: { kind: "continue", token: resumeToken("thr_lost") } }), refusing)
    expect(launch).toEqual({ kind: "missing", why: "Codex 0.200.0 could not resume its thread thr_lost: no rollout found for thread id thr_lost" })
    expect(methods(talk)).not.toContain("thread/start")
    expect(w.processes.live()).toEqual([])
  })

  test("a step of the opening Codex refuses, or a Codex that ends first, is missing in words, naming the build that refused once it has said which", async () => {
    const refusing = { ...HANDSHAKE, initialize: () => ({ error: { code: -32603, message: "bad config" } }) }
    expect((await opening(fake(), plan({}), refusing)).launch).toEqual({ kind: "missing", why: "Codex would not start: bad config" })
    const unread = { ...HANDSHAKE, "config/read": () => ({ error: { code: -32603, message: "config.toml does not parse" } }) }
    expect((await opening(fake(), plan({}), unread)).launch).toEqual({ kind: "missing", why: "Codex 0.200.0 could not read its configuration, so Tend did not start a thread that would replace your developer instructions: config.toml does not parse" })
    const skills = { ...HANDSHAKE, "skills/extraRoots/set": () => ({ error: { code: -32601, message: "Method not found" } }) }
    expect((await opening(fake(), plan({}), skills)).launch).toEqual({ kind: "missing", why: "Codex 0.200.0 would not take Tend's skills: Method not found" })
    const unopened = { ...HANDSHAKE, "thread/start": () => ({ error: { code: -32603, message: "not signed in" } }) }
    expect((await opening(fake(), plan({}), unopened)).launch).toEqual({ kind: "missing", why: "Codex 0.200.0 would not open a conversation: not signed in" })
    const nameless = { ...HANDSHAKE, "thread/start": () => ({ result: { thread: {} } }) }
    expect((await opening(fake(), plan({}), nameless)).launch).toEqual({ kind: "missing", why: "Codex 0.200.0 opened a conversation it did not name" })
    const unversioned = { ...HANDSHAKE, initialize: () => ({ result: {} }), "thread/start": () => ({ result: { thread: {} } }) }
    expect((await opening(fake(), plan({}), unversioned)).launch).toEqual({ kind: "missing", why: "Codex opened a conversation it did not name" })
    const w = fake()
    const launch = codex(w.world, { name: CODEX, executable: EXECUTABLE, homes: "/homes" }).launch(plan({}), new AbortController().signal)
    const program = await w.processes.piped()
    await program.says.close()
    w.processes.end(program.group, { kind: "code", code: 1 })
    expect(await launch).toEqual({ kind: "missing", why: "Codex ended before it would start" })
  })

  test("is missing when the program is not there", async () => {
    const launch = await codex(fakeWorld(FAKE_START).world, { name: CODEX, executable: EXECUTABLE, homes: "/homes" }).launch(plan({}), new AbortController().signal)
    expect(launch).toEqual({ kind: "missing", why: `Codex is not at ${EXECUTABLE}` })
  })
})

describe("what a launch writes", () => {
  test("goes only into the run's own folder, cleared first: each skill one folder deep under its name", async () => {
    const w = fake()
    await w.files.writeAtomic("/runs/run-1/skills/stale/SKILL.md", new TextEncoder().encode("left by an earlier launch"))
    await launchedOn(w, plan({ skills: [skill("review"), skill("a.b_c-2")] }))
    expect(await w.files.list("/")).toEqual(["//runs"])
    expect(await w.files.list("/runs/run-1/skills")).toEqual(["/runs/run-1/skills/a.b_c-2", "/runs/run-1/skills/review"])
    expect(new TextDecoder().decode(await w.files.read("/runs/run-1/skills/review/SKILL.md"))).toBe(skill("review").body)
  })

  test("is refused before anything is written or run when the plan carries no hook, a fork, a key tag, a relative or overlapping folder, or a server or hook not named by absolute path", async () => {
    const refused: readonly (readonly [Partial<LaunchPlan>, string])[] = [
      [{ hook: null }, "Codex is gated by its own asks, which Tend's hook answers, so every launch takes a hook"],
      [{ resume: { kind: "fork", token: resumeToken("thr_1") } }, "Codex has no fork in Tend yet: a branch is a new conversation"],
      [{ route: { ...route("high"), credential: { kind: "tag", name: CredentialName.spelled("work") } } }, "Codex runs on an account home or its own sign-in, not on the key tag work"],
      [{ hook: { ...HOOK, command: "bun" } }, "Tend's hook is named by absolute path, not bun"],
      [{ mcp: { ...plan({}).mcp, command: "bun" } }, "Tend's MCP server is named by absolute path, not bun"],
      [{ folder: "runs/run-1" }, "the run's folder and the working folder are absolute paths free of `..`"],
      [{ folder: "/data/../work/tendy" }, "the run's folder and the working folder are absolute paths free of `..`"],
      [{ folder: "/work/tendy/.tend" }, "the run's folder and the working folder overlap, and a launch clears its folder"],
      [{ cwd: "/runs/run-1/work" }, "the run's folder and the working folder overlap, and a launch clears its folder"],
    ]
    for (const [change, why] of refused) {
      const w = fake()
      const launch = await codex(w.world, { name: CODEX, executable: EXECUTABLE, homes: "/homes" }).launch(plan(change), new AbortController().signal)
      expect([change, launch]).toEqual([change, { kind: "invalid", why }])
      expect(w.processes.ran()).toEqual([])
      expect(await w.files.list("/").catch(() => [])).toEqual([])
    }
  })
})

describe("an account home", () => {
  test("runs Codex with CODEX_HOME at that home, the person's whole setup and threads linked in, its own sign-in and run state its own; on its own sign-in the daemon's own CODEX_HOME is Codex's, and an account's home wins over it", async () => {
    const w = fake()
    w.env.set("CODEX_HOME", "/Users/ana/.codex-elsewhere")
    const write = (path: string): Promise<void> => w.files.writeAtomic(path, new TextEncoder().encode("ana's"))
    const setup = ["config.toml", "AGENTS.md", "rules/default.rules", "prompts/review.md", "hooks.json", "skills/one/SKILL.md", "plugins/one.json", "history.jsonl"]
    const accounts = ["auth.json", "models_cache.json", "installation_id", "state_5.sqlite", "logs_2.sqlite-wal", "sqlite/one.db", "ipc/socket", "app-server-daemon/pid", "session_index.jsonl", ".codex-global-state.json", "shell_snapshots/one.sh", "tmp/one"]
    for (const entry of [...setup, ...accounts, "sessions/1.jsonl"]) await write(`/Users/ana/.codex-elsewhere/${entry}`)
    const bench = await launchedOn(w, plan({ route: { ...route("high"), credential: { kind: "home", name: CredentialName.spelled("work") } } }))
    expect(bench.env.CODEX_HOME).toBe("/homes/codex/work")
    const top = (entry: string): string => entry.split("/")[0]!
    for (const entry of setup) expect([entry, await w.files.kind(`/homes/codex/work/${top(entry)}`)]).toEqual([entry, { kind: "symlink", to: `/Users/ana/.codex-elsewhere/${top(entry)}` }])
    for (const entry of accounts) expect([entry, await w.files.kind(`/homes/codex/work/${top(entry)}`)]).toEqual([entry, { kind: "missing" }])
    expect(await w.files.kind("/homes/codex/work/sessions")).toEqual({ kind: "symlink", to: "/Users/ana/.codex-elsewhere/sessions" })
    const own = await launchedOn(w)
    expect(own.env.CODEX_HOME).toBe("/Users/ana/.codex-elsewhere")
  })
})

const asked = async (bench: Bench, id: number, method: string, params: Fields): Promise<unknown> => {
  await bench.talk.say({ id, method, params })
  const reply = await bench.talk.sentWith((frame) => frame.id === id && frame.method === undefined)
  return reply.result ?? reply.error
}

const commandAsk = (change: Fields): Fields => ({ threadId: "thr_1", turnId: "turn_1", itemId: "item_1", command: "touch a", cwd: "/work/tendy", reason: null, availableDecisions: ["accept", "decline"], ...change })

describe("Codex's own asks, answered through the plan's hook", () => {
  test("a command is put to the hook as a shell call in its folder, with the hook's environment, and accepted when the gate allows it", async () => {
    const w = fake()
    w.processes.script(BUN, { kind: "ends", output: said(hookAnswer({ kind: "allow" }).stdout) })
    const bench = await launchedOn(w, plan({ hook: { ...HOOK, env: { TEND_TENDY_TOKEN: SECRET, TEND_HOOK_ONLY: "hook's own" } } }))
    expect(await asked(bench, 7, "item/commandExecution/requestApproval", commandAsk({}))).toEqual({ decision: "accept" })
    const hook = w.processes.ran().find((one) => one.program === BUN)!
    expect([hook.args, hook.cwd, JSON.parse(new TextDecoder().decode(hook.stdin))]).toEqual([HOOK.args, "/work/tendy", { tool: "shell", input: { command: "touch a" }, cwd: "/work/tendy" }])
    expect(Object.fromEntries(hook.env)).toEqual({ PATH: "/usr/bin", HOME: "/Users/ana", OPENAI_API_KEY: "the-person's-key", GITHUB_TOKEN: "not-named-for-codex", TEND_TENDY_TOKEN: SECRET, TEND_HOOK_ONLY: "hook's own" })
  })

  test("a command the gate refuses, or the hook could not judge, or a hook that fails or is not there, is declined", async () => {
    const outputs: readonly Output[] = [
      said(hookAnswer({ kind: "refuse", reason: "not today" }).stdout),
      said(hookBlocked("Tend could not be reached").stdout, 2),
      said(hookAnswer({ kind: "allow" }).stdout, 1),
      { exit: { kind: "not-started", why: "no such file" }, stdout: new Uint8Array(), stderr: new Uint8Array() },
    ]
    for (const output of outputs) {
      const w = fake()
      w.processes.script(BUN, { kind: "ends", output })
      const bench = await launchedOn(w)
      expect(await asked(bench, 7, "item/commandExecution/requestApproval", commandAsk({}))).toEqual({ decision: "decline" })
    }
  })

  test("a hook that has not answered within its patience is declined", async () => {
    const w = fake()
    w.processes.script(BUN, { kind: "runs" })
    const bench = await launchedOn(w)
    const answer = asked(bench, 7, "item/commandExecution/requestApproval", commandAsk({}))
    await settled(() => w.processes.ran().some((one) => one.program === BUN))
    w.clock.advance(ASK_PATIENCE_MS - 1)
    await settled(() => true)
    expect(bench.talk.sent.some((frame) => frame.id === 7)).toBe(false)
    w.clock.advance(1)
    expect(await answer).toEqual({ decision: "decline" })
  })

  test("an ask the gate cannot judge is declined without asking: a write to a running command, a command not named as words, an ask that offers no accept and decline", async () => {
    const changes: readonly Fields[] = [{ kind: "writeStdin" }, { command: ["touch", "a"] }, { availableDecisions: ["accept", "cancel"] }, { availableDecisions: ["decline", "cancel"] }]
    for (const change of changes) {
      const w = fake()
      w.processes.script(BUN, { kind: "ends", output: said(hookAnswer({ kind: "allow" }).stdout) })
      const bench = await launchedOn(w)
      expect([change, await asked(bench, 7, "item/commandExecution/requestApproval", commandAsk(change))]).toEqual([change, { decision: "decline" }])
      expect(w.processes.ran().some((one) => one.program === BUN)).toBe(false)
    }
  })

  test("an ask with no folder of its own, or no list of decisions, is judged in the working folder, whatever else it carries", async () => {
    const w = fake()
    w.processes.script(BUN, { kind: "ends", output: said(hookAnswer({ kind: "allow" }).stdout) })
    const bench = await launchedOn(w)
    const ask = commandAsk({ cwd: "relative", availableDecisions: null, proposedExecpolicyAmendment: ["touch"], additionalPermissions: { network: true } })
    expect(await asked(bench, 7, "item/commandExecution/requestApproval", ask)).toEqual({ decision: "accept" })
    expect(JSON.parse(new TextDecoder().decode(w.processes.ran().find((one) => one.program === BUN)!.stdin)).cwd).toBe("/work/tendy")
  })

  test("a file change is put to the hook once for each file it changes, as Codex opened it, and accepted only when the gate allows every one", async () => {
    const changes = [{ path: "/work/tendy/a.ts", kind: { type: "update" }, diff: "+a" }, { path: "/work/tendy/b.ts", kind: { type: "add" }, diff: "+b" }]
    const opened = (bench: Bench, id: string, held: readonly Fields[]): Promise<void> =>
      bench.talk.say({ method: "item/started", params: { threadId: "thr_1", turnId: "turn_1", item: { type: "fileChange", id, changes: held, status: "inProgress" } } })

    const w = fake()
    w.processes.script(BUN, { kind: "ends", output: said(hookAnswer({ kind: "allow" }).stdout) })
    const bench = await launchedOn(w)
    await opened(bench, "item_2", changes)
    expect(await asked(bench, 8, "item/fileChange/requestApproval", { threadId: "thr_1", turnId: "turn_1", itemId: "item_2", reason: null, grantRoot: null })).toEqual({ decision: "accept" })
    const questions = w.processes.ran().filter((one) => one.program === BUN).map((one) => JSON.parse(new TextDecoder().decode(one.stdin)))
    expect(questions).toEqual(changes.map((change) => ({ tool: "apply_patch", input: change, cwd: "/work/tendy" })))
    expect(await asked(bench, 9, "item/fileChange/requestApproval", { threadId: "thr_1", itemId: "item_unknown" })).toEqual({ decision: "decline" })
    await opened(bench, "item_3", [changes[0]!, { kind: { type: "update" }, diff: "+x" }])
    expect(await asked(bench, 10, "item/fileChange/requestApproval", { threadId: "thr_1", itemId: "item_3" })).toEqual({ decision: "decline" })
    await bench.talk.say({ method: "item/completed", params: { threadId: "thr_1", item: { type: "fileChange", id: "item_2", changes, status: "completed" } } })
    expect(await asked(bench, 11, "item/fileChange/requestApproval", { threadId: "thr_1", itemId: "item_2" })).toEqual({ decision: "decline" })

    const split = fake()
    split.processes.scriptOnce(BUN, [], { kind: "ends", output: said(hookAnswer({ kind: "allow" }).stdout) })
    split.processes.scriptOnce(BUN, [], { kind: "ends", output: said(hookAnswer({ kind: "refuse", reason: "not b" }).stdout) })
    const judging = await launchedOn(split)
    await opened(judging, "item_4", changes)
    expect(await asked(judging, 12, "item/fileChange/requestApproval", { threadId: "thr_1", itemId: "item_4" })).toEqual({ decision: "decline" })
  })

  test("a file change that also asks to write freely under a folder from then on is declined without asking, since the gate would not see what follows", async () => {
    const w = fake()
    w.processes.script(BUN, { kind: "ends", output: said(hookAnswer({ kind: "allow" }).stdout) })
    const bench = await launchedOn(w)
    await bench.talk.say({ method: "item/started", params: { threadId: "thr_1", turnId: "turn_1", item: { type: "fileChange", id: "item_5", changes: [{ path: "/work/tendy/a.ts", kind: { type: "update" }, diff: "+a" }], status: "inProgress" } } })

    expect(await asked(bench, 13, "item/fileChange/requestApproval", { threadId: "thr_1", turnId: "turn_1", itemId: "item_5", reason: null, grantRoot: "/work/tendy" })).toEqual({ decision: "decline" })
    expect(w.processes.ran().some((one) => one.program === BUN)).toBe(false)
  })

  test("a permissions ask is answered as the old app did when the person cancelled; anything else is refused in words", async () => {
    const bench = await launched()
    expect(await asked(bench, 12, "item/permissions/requestApproval", { permissions: { network: { enabled: true } }, cwd: "/work/tendy" })).toEqual({ permissions: {}, scope: "turn" })
    expect(await asked(bench, 15, "account/login/start", {})).toEqual({ code: -32601, message: "Tend does not serve account/login/start requests." })
  })
})

const raisedOn = async (bench: Bench): Promise<Asked> => {
  for (;;) {
    const event = await nextEvent(bench)
    if (event.kind === "asked") return event.asked
  }
}

const takenBackOn = async (bench: Bench): Promise<string> => {
  for (;;) {
    const event = await nextEvent(bench)
    if (event.kind === "ask-taken-back") return `${event.id} ${event.because}`
  }
}

const userInput = (id: number, questions: unknown): Fields => ({ id, method: "item/tool/requestUserInput", params: { threadId: "thr_1", turnId: "turn_1", itemId: `item_${String(id)}`, questions, isBlocking: true, autoResolutionMs: null } })

const replyTo = async (bench: Bench, id: number): Promise<unknown> => {
  const reply = await bench.talk.sentWith((frame) => frame.id === id && frame.method === undefined)
  return reply.result ?? reply.error
}

const FRUIT = { id: "fruit", header: "Fruit", question: "Which fruit do you prefer?", isOther: false, isSecret: false, options: [{ label: "Apples", description: "Crisp" }, { label: "Bananas", description: "Soft" }] }

describe("Codex's own questions become Tend asks (from codex-transport.test.ts)", () => {
  test("one question is raised with its header as the title and answered on its id with the label picked", async () => {
    const bench = await launched()
    await bench.talk.say(userInput(11, [FRUIT]))
    expect(await raisedOn(bench)).toEqual({ id: askedId("11"), title: "Fruit", questions: [{ words: "Fruit: Which fruit do you prefer?", options: [{ label: "Apples", description: "Crisp", recommended: false }, { label: "Bananas", description: "Soft", recommended: false }], several: false, ownWords: "none" }], deadlineMs: null })
    expect(await bench.running.answer(askedId("11"), { kind: "replies", replies: [{ kind: "picked", labels: ["Bananas"] }] })).toEqual({ kind: "taken" })
    expect(await replyTo(bench, 11)).toEqual({ answers: { fruit: { answers: ["Bananas"] } } })
  })

  test("the words a person answers name what the title carried: a question's header, and the server that asks", async () => {
    const bench = await launched()
    await bench.talk.say(userInput(13, [FRUIT]))
    const header = await raisedOn(bench)
    await bench.talk.say({ id: 23, method: "mcpServer/elicitation/request", params: { threadId: "thr_1", serverName: "tracker", mode: "url", message: "Sign in to the tracker.", url: "https://tracker.example/auth?c=1", elicitationId: "el_2" } })
    const elicited = await raisedOn(bench)
    expect([header.questions[0]!.words, elicited.questions[0]!.words]).toEqual(["Fruit: Which fruit do you prefer?", "tracker asks: Sign in to the tracker.\n\nhttps://tracker.example/auth?c=1"])
  })

  test("several questions, own words and a masked one are one ask, answered keyed by each id; a dismissal is empty answers", async () => {
    const bench = await launched()
    const questions = [FRUIT, { id: "why", question: "Why?", isOther: true, isSecret: false, options: [{ label: "Taste" }] }, { id: "token", question: "Your token?", isSecret: true }]
    await bench.talk.say(userInput(12, questions))
    const ask = await raisedOn(bench)
    expect([ask.title, ask.questions.map((one) => [one.words, one.options.length, one.ownWords])]).toEqual(["Codex asks", [["Which fruit do you prefer?", 2, "none"], ["Why?", 1, "shown"], ["Your token?", 0, "masked"]]])
    const answer = { kind: "replies", replies: [{ kind: "picked", labels: ["Apples"] }, { kind: "words", words: "It is sweet" }, { kind: "words", words: "s3cret" }] } as const
    expect(await bench.running.answer(askedId("12"), answer)).toEqual({ kind: "taken" })
    expect(await replyTo(bench, 12)).toEqual({ answers: { fruit: { answers: ["Apples"] }, why: { answers: ["It is sweet"] }, token: { answers: ["s3cret"] } } })
    await bench.talk.say(userInput(13, [FRUIT]))
    await raisedOn(bench)
    expect(await bench.running.answer(askedId("13"), { kind: "dismissed" })).toEqual({ kind: "taken" })
    expect(await replyTo(bench, 13)).toEqual({ answers: { fruit: { answers: [] } } })
  })

  test("an answer that does not fit is refused in words and the question stays open; a settled id, and one never raised, are refused as no longer waited on", async () => {
    const bench = await launched()
    await bench.talk.say(userInput(14, [FRUIT]))
    await raisedOn(bench)
    expect(await bench.running.answer(askedId("14"), { kind: "replies", replies: [{ kind: "picked", labels: ["Pears"] }] })).toEqual({ kind: "refused", why: '"Pears" is not an option of "Fruit: Which fruit do you prefer?": pick Apples, Bananas' })
    expect(await bench.running.answer(askedId("14"), { kind: "replies", replies: [{ kind: "picked", labels: ["Apples"] }] })).toEqual({ kind: "taken" })
    expect(await bench.running.answer(askedId("14"), { kind: "dismissed" })).toEqual({ kind: "not-waiting", why: "Codex no longer waits on the question 14" })
    expect(await bench.running.answer(askedId("99"), { kind: "dismissed" })).toEqual({ kind: "not-waiting", why: "Codex no longer waits on the question 99" })
  })

  test("a group Tend cannot show, or one over 32 questions, can only be dismissed, and its dismissal declines on its id as the old app did", async () => {
    const bench = await launched()
    await bench.talk.say(userInput(31, []))
    const empty = await raisedOn(bench)
    expect([empty.title, empty.questions]).toEqual(["Codex asked something Tend cannot show: requestUserInput carried no questions Tend can ask. Dismiss it here; Codex hears that you declined.", []])
    expect(await bench.running.answer(askedId("31"), { kind: "replies", replies: [] })).toEqual({ kind: "refused", why: "this question cannot be shown, so it can only be dismissed" })
    expect(await bench.running.answer(askedId("31"), { kind: "dismissed" })).toEqual({ kind: "taken" })
    expect(await replyTo(bench, 31)).toEqual({ code: -32601, message: "The person declined questions Tend could not show them (requestUserInput carried no questions Tend can ask.)." })
    await bench.talk.say(userInput(32, Array.from({ length: 33 }, (_, at) => ({ ...FRUIT, id: `q${String(at)}` }))))
    expect((await raisedOn(bench)).title).toContain("requestUserInput asked 33 questions; Tend asks at most 32.")
    await bench.talk.say(userInput(33, [FRUIT, "junk"]))
    expect((await raisedOn(bench)).questions).toEqual([])
    expect(bench.talk.sent.some((frame) => frame.id === 32 || frame.id === 33)).toBe(false)
  })

  test("Codex resolving the request takes the question back, and so do the turn's end, a stop and the exit", async () => {
    const bench = await launched()
    await bench.talk.say(userInput(17, [FRUIT]))
    await raisedOn(bench)
    await bench.talk.say({ method: "serverRequest/resolved", params: { threadId: "thr_1", requestId: 17 } })
    expect(await takenBackOn(bench)).toBe("17 program")
    expect(await bench.running.answer(askedId("17"), { kind: "dismissed" })).toEqual({ kind: "not-waiting", why: "Codex no longer waits on the question 17" })
    await bench.talk.say(userInput(18, [FRUIT]))
    await raisedOn(bench)
    await bench.talk.say({ method: "turn/completed", params: { threadId: "thr_1", turn: { id: "turn_1", status: "completed" } } })
    expect(await takenBackOn(bench)).toBe("18 turn-ended")
    await bench.talk.say(userInput(19, [FRUIT]))
    await raisedOn(bench)
    bench.w.processes.end(bench.talk.program.group, { kind: "code", code: 0 })
    expect(await takenBackOn(bench)).toBe("19 exited")
  })

  test("an MCP form elicitation is one question per field, answered with the MCP result on its id; a dismissal is the program's cancel", async () => {
    const bench = await launched()
    const requestedSchema = {
      type: "object",
      properties: {
        project: { type: "string", title: "Project", oneOf: [{ const: "web", title: "Web app" }, { const: "api", title: "API" }] },
        title: { type: "string", title: "Title", description: "One line." },
        priority: { type: "integer", title: "Priority" },
      },
      required: ["project", "title"],
    }
    await bench.talk.say({ id: 20, method: "mcpServer/elicitation/request", params: { threadId: "thr_1", turnId: "turn_1", serverName: "tracker", _meta: null, mode: "form", message: "File the bug where?", requestedSchema } })
    const ask = await raisedOn(bench)
    expect([ask.title, ask.questions.map((one) => [one.words, one.options.map((option) => option.label), one.ownWords])]).toEqual(["tracker asks", [["tracker asks: Project", ["Web app", "API"], "none"], ["One line.", [], "shown"], ["Priority", [], "shown"]]])
    const wrong = { kind: "replies", replies: [{ kind: "picked", labels: ["API"] }, { kind: "words", words: "Crash" }, { kind: "words", words: "high" }] } as const
    expect(await bench.running.answer(askedId("20"), wrong)).toEqual({ kind: "refused", why: 'The field "priority" takes a whole number, not "high".' })
    const right = { kind: "replies", replies: [{ kind: "picked", labels: ["API"] }, { kind: "words", words: "Crash on save" }, { kind: "words", words: "2" }] } as const
    expect(await bench.running.answer(askedId("20"), right)).toEqual({ kind: "taken" })
    expect(await replyTo(bench, 20)).toEqual({ action: "accept", content: { project: "api", title: "Crash on save", priority: 2 }, _meta: null })
    await bench.talk.say({ id: 21, method: "mcpServer/elicitation/request", params: { threadId: "thr_1", serverName: "docs", message: "Sign in?", mode: "form" } })
    expect((await raisedOn(bench)).questions).toEqual([])
    expect(await bench.running.answer(askedId("21"), { kind: "dismissed" })).toEqual({ kind: "taken" })
    expect(await replyTo(bench, 21)).toEqual({ action: "cancel", content: null, _meta: null })
  })

  test("a URL elicitation carries its address, and done or decline are the program's own actions", async () => {
    const bench = await launched()
    await bench.talk.say({ id: 22, method: "mcpServer/elicitation/request", params: { threadId: "thr_1", serverName: "tracker", mode: "url", message: "Sign in to the tracker.", url: "https://tracker.example/auth?c=1", elicitationId: "el_1" } })
    const ask = await raisedOn(bench)
    expect(ask.questions.map((one) => [one.words, one.options.map((option) => option.label)])).toEqual([["tracker asks: Sign in to the tracker.\n\nhttps://tracker.example/auth?c=1", ["I've completed it", "Decline"]]])
    expect(await bench.running.answer(askedId("22"), { kind: "replies", replies: [{ kind: "picked", labels: ["Decline"] }] })).toEqual({ kind: "taken" })
    expect(await replyTo(bench, 22)).toEqual({ action: "decline", content: null, _meta: null })
  })
})

describe("Codex's facts through the running adapter", () => {
  test("the context its token count names against its window and the sandbox its thread answered with are the facts, in that order, as the count comes in", async () => {
    const bench = await launchedOn(fake(), plan({}), { ...HANDSHAKE, "thread/start": () => ({ result: { thread: { id: "thr_1" }, sandbox: { type: "readOnly" } } }) })
    expect(await bench.running.deliver(prompt("go"))).toEqual({ kind: "taken" })
    await bench.talk.say({ method: "turn/started", params: { threadId: "thr_1", turn: { id: "turn_1", status: "inProgress" } } })
    await until(bench, "turn-started")
    await bench.talk.say({ method: "thread/tokenUsage/updated", params: { threadId: "thr_1", turnId: "turn_1", tokenUsage: { last: { totalTokens: 41_300, inputTokens: 40_000, cachedInputTokens: 30_000, outputTokens: 1_300, reasoningOutputTokens: 100 }, modelContextWindow: 258_400 } } })
    expect([await nextEvent(bench), await nextEvent(bench)]).toEqual([{ kind: "usage", inputTokens: 40_000, outputTokens: 1_300 }, { kind: "facts", facts: [{ id: "context", label: "context", value: "41.2k / 258.4k (16%)" }, { id: "sandbox", label: "sandbox", value: "readOnly" }] }])
  })
})

describe("words delivered to a running Codex", () => {
  test("a prompt starts a turn on the thread with the route's model and effort; mid-turn a prompt is busy, a steer goes to the running turn, and a queue or a follow-up is not taken", async () => {
    const bench = await launched()
    expect(await bench.running.deliver(prompt("go"))).toEqual({ kind: "taken" })
    const start = await bench.talk.sentWith((frame) => frame.method === "turn/start")
    expect(start.params).toEqual({ model: "stand-in-large", effort: "high", threadId: "thr_1", input: [{ type: "text", text: "go", textElements: [] }] })
    await bench.talk.say({ method: "turn/started", params: { threadId: "thr_1", turn: { id: "turn_1", status: "inProgress" } } })
    await until(bench, "turn-started")
    expect(await bench.running.deliver(prompt("again"))).toEqual({ kind: "busy" })
    expect(await bench.running.deliver(words("later", "queue"))).toEqual({ kind: "unsupported", mode: "queue" })
    expect(await bench.running.deliver(words("then", "followUp"))).toEqual({ kind: "unsupported", mode: "followUp" })
    expect(await bench.running.deliver(words("and this", "steer"))).toEqual({ kind: "taken" })
    const steer = await bench.talk.sentWith((frame) => frame.method === "turn/steer")
    expect(steer.params).toEqual({ threadId: "thr_1", input: [{ type: "text", text: "and this", textElements: [] }], expectedTurnId: "turn_1" })
  })

  test("between turns a steer is refused as the old app refused it, and once Codex completes a turn the next prompt is taken", async () => {
    const bench = await launched()
    expect(await bench.running.deliver(words("now", "steer"))).toEqual({ kind: "refused", why: NO_TURN_TO_STEER })
    expect(methods(bench.talk)).not.toContain("turn/steer")
    expect(await bench.running.deliver(prompt("now"))).toEqual({ kind: "taken" })
    expect(methods(bench.talk).at(-1)).toBe("turn/start")
    await bench.talk.say({ method: "turn/completed", params: { threadId: "thr_1", turn: { id: "turn_1", status: "completed", error: null } } })
    await until(bench, "turn-ended")
    expect(await bench.running.deliver(prompt("next"))).toEqual({ kind: "taken" })
  })

  test("an image goes as a local image by its path, never inline, and other files are named in the manifest", async () => {
    const bench = await launched()
    await bench.running.deliver({ text: "look", mode: "prompt", attachments: [
      { name: "shot.png", mimeType: "image/png", sizeBytes: 10, path: "/tmp/shot.png", base64: "AAAA" },
      { name: "notes.txt", mimeType: "text/plain", sizeBytes: 5, path: "/tmp/notes.txt", base64: null },
    ] })
    const start = await bench.talk.sentWith((frame) => frame.method === "turn/start")
    expect((start.params as Fields).input).toEqual([{ type: "text", text: 'look\n\n[tend attachments]\n[Attached file "notes.txt" (text/plain, 5 bytes) is saved at: /tmp/notes.txt]', textElements: [] }, { type: "localImage", path: "/tmp/shot.png" }])
  })

  test("images with no words ask it to look, more than eight files is refused in words, and Codex takes eight images", async () => {
    const bench = await launched()
    const image = { name: "shot.png", mimeType: "image/png", sizeBytes: 10, path: "/tmp/shot.png", base64: null }
    expect(await bench.running.deliver({ text: "x", mode: "prompt", attachments: Array.from({ length: 9 }, () => image) })).toEqual({ kind: "refused", why: "A prompt can carry at most 8 attachments." })
    await bench.running.deliver({ text: "", mode: "prompt", attachments: [image] })
    const start = await bench.talk.sentWith((frame) => frame.method === "turn/start")
    expect((start.params as Fields).input).toEqual([{ type: "text", text: "Please inspect the attached files.", textElements: [] }, { type: "localImage", path: "/tmp/shot.png" }])
    expect(codex(fake().world, { name: CODEX, executable: EXECUTABLE, homes: "/homes" }).limits()).toEqual({ attachments: 8, images: 8 })
  })

  test("a turn or a steer Codex refuses comes back in its words", async () => {
    const refusing = { ...HANDSHAKE, "turn/start": () => ({ error: { code: -32600, message: "unknown model" } }), "turn/steer": () => ({ error: { code: -32600, message: "input too long" } }) }
    const bench = await launchedOn(fake(), plan({}), refusing)
    expect(await bench.running.deliver(prompt("go"))).toEqual({ kind: "refused", why: "unknown model" })
    const steering = await launchedOn(fake(), plan({}), { ...refusing, "turn/start": HANDSHAKE["turn/start"]! })
    await steering.running.deliver(prompt("go"))
    await steering.talk.say({ method: "turn/started", params: { threadId: "thr_1", turn: { id: "turn_1" } } })
    await until(steering, "turn-started")
    expect(await steering.running.deliver(words("more", "steer"))).toEqual({ kind: "refused", why: "input too long" })
  })
})

describe("Codex compacting (from codex-transport.ts)", () => {
  test("a compaction asked of it is thread/compact/start on its thread; the compaction item reads as compacting and the reset inside the turn Codex runs for it", async () => {
    const bench = await launchedOn(fake(), plan({}), { ...HANDSHAKE, "thread/compact/start": () => ({ result: {} }) })
    expect(await bench.running.compact(null)).toEqual({ kind: "taken" })
    const asked = await bench.talk.sentWith((frame) => frame.method === "thread/compact/start")
    expect(asked.params).toEqual({ threadId: "thr_1" })
    expect(await bench.running.compact(null)).toEqual({ kind: "busy" })
    expect(await bench.running.deliver(words("meanwhile", "prompt"))).toEqual({ kind: "busy" })
    await bench.talk.say({ method: "turn/started", params: { threadId: "thr_1", turn: { id: "turn_4", status: "inProgress", items: [] } } })
    await bench.talk.say({ method: "item/started", params: { item: { type: "contextCompaction", id: "item_9" }, threadId: "thr_1", turnId: "turn_4" } })
    await bench.talk.say({ method: "item/completed", params: { item: { type: "contextCompaction", id: "item_9" }, threadId: "thr_1", turnId: "turn_4" } })
    await bench.talk.say({ method: "turn/completed", params: { threadId: "thr_1", turn: { id: "turn_4", status: "completed", items: [] } } })
    const kinds: string[] = []
    let got = await nextEvent(bench)
    while (got.kind !== "turn-ended") {
      kinds.push(got.kind)
      got = await nextEvent(bench)
    }
    expect(kinds.filter((kind) => kind !== "launched" && kind !== "resumable")).toEqual(["turn-started", "compacting", "context-reset"])
    expect(await bench.running.deliver(words("after", "prompt"))).toEqual({ kind: "taken" })
  })

  test("a compaction Codex refuses comes back in its words, and the next is taken", async () => {
    let refuse = true
    const bench = await launchedOn(fake(), plan({}), { ...HANDSHAKE, "thread/compact/start": () => (refuse ? { error: { code: -32600, message: "thread is busy" } } : { result: {} }) })
    expect(await bench.running.compact(null)).toEqual({ kind: "refused", why: "thread is busy" })
    refuse = false
    expect(await bench.running.compact(null)).toEqual({ kind: "taken" })
  })
})

describe("a stop", () => {
  test("between turns says nothing was running; mid-turn it interrupts the turn Codex named, and Codex's refusal comes back in its words", async () => {
    const bench = await launchedOn(fake(), plan({}), { ...HANDSHAKE, "turn/interrupt": (params) => (params.turnId === "turn_1" ? { result: {} } : { error: { code: -32600, message: "no active turn" } }) })
    expect(await bench.running.stop()).toEqual({ kind: "nothing-running" })
    await bench.running.deliver(prompt("go"))
    await bench.talk.say({ method: "turn/started", params: { threadId: "thr_1", turn: { id: "turn_1" } } })
    await until(bench, "turn-started")
    expect(await bench.running.stop()).toEqual({ kind: "accepted" })
    expect((await bench.talk.sentWith((frame) => frame.method === "turn/interrupt")).params).toEqual({ threadId: "thr_1", turnId: "turn_1" })
    await bench.talk.say({ method: "turn/completed", params: { threadId: "thr_1", turn: { id: "turn_1", status: "interrupted" } } })
    await until(bench, "turn-ended")
    expect(await bench.running.stop()).toEqual({ kind: "nothing-running" })
    await bench.running.deliver(prompt("go"))
    await bench.talk.say({ method: "turn/started", params: { threadId: "thr_1", turn: { id: "turn_2" } } })
    await until(bench, "turn-started")
    expect(await bench.running.stop()).toEqual({ kind: "refused", why: "Codex would not interrupt its turn: no active turn" })
  })
})

describe("a Codex that ends", () => {
  test("has exited with its code, answers no stop or delivery it was waiting on, and takes nothing more", async () => {
    const bench = await launchedOn(fake(), plan({}), { ...HANDSHAKE, "turn/interrupt": () => null })
    await bench.running.deliver(prompt("go"))
    await bench.talk.say({ method: "turn/started", params: { threadId: "thr_1", turn: { id: "turn_1" } } })
    await until(bench, "turn-started")
    const stopping = bench.running.stop()
    await bench.talk.sentWith((frame) => frame.method === "turn/interrupt")
    await bench.talk.program.says.close()
    bench.w.processes.end(bench.talk.program.group, { kind: "code", code: 3 })
    expect(await stopping).toEqual({ kind: "nothing-running" })
    expect(await nextEvent(bench)).toEqual({ kind: "exited", code: 3 })
    expect(await bench.running.deliver(prompt("hello?"))).toEqual({ kind: "gone" })
    expect(await bench.running.stop()).toEqual({ kind: "nothing-running" })
  })
})

const listingOn = async (w: FakeWorld, answer: (frame: Fields) => Reply, signal: AbortSignal = new AbortController().signal) => {
  const asking = codex(w.world, { name: CODEX, executable: EXECUTABLE, homes: "/homes" }).models(signal)
  const program = await w.processes.piped()
  const sent: Fields[] = []
  void (async () => {
    for await (const line of lines(program.sent)) {
      const frame = JSON.parse(line) as Fields
      sent.push(frame)
      const reply = typeof frame.method === "string" && Object.hasOwn(frame, "id") ? answer(frame) : null
      if (reply !== null) await program.says.write(lineBytes(JSON.stringify({ id: frame.id, ...reply })))
    }
  })().catch(() => null)
  return { asking, program, sent }
}

const ROWS = [
  { id: "gpt-a", displayName: "GPT A", hidden: false, supportedReasoningEfforts: [{ reasoningEffort: "low", description: "" }, { reasoningEffort: "high", description: "" }], defaultReasoningEffort: "high", inputModalities: ["text", "image"] },
  { id: "gpt-hidden", displayName: "Hidden", hidden: true, supportedReasoningEfforts: [], defaultReasoningEffort: null },
]

const pages = (frame: Fields): Reply => {
  const params = (frame.params ?? {}) as Fields
  if (frame.method === "initialize") return { result: { userAgent: "codex_cli_rs/0.200.0" } }
  if (frame.method === "config/read") return { result: { config: { model: "gpt-b", model_reasoning_effort: "medium" } } }
  if (frame.method !== "model/list") return null
  if (params.cursor === undefined) return { result: { data: ROWS, nextCursor: "p2" } }
  return { result: { data: [{ id: "gpt-b-2026", model: "gpt-b", displayName: "GPT B", supportedReasoningEfforts: [{ reasoningEffort: "low" }, { reasoningEffort: "medium" }], defaultReasoningEffort: "low", inputModalities: ["text"] }, { id: "gpt-c", displayName: "GPT C", supportedReasoningEfforts: [{ reasoningEffort: "medium" }], defaultReasoningEffort: "minimal" }], nextCursor: null } }
}

describe("Codex's models", () => {
  test("are read from an app server that opens no thread, initialized, its config's model preferred at its config's effort, page by page, each with its own levels and its own default and whether it takes images, hidden ones left off", async () => {
    const w = fake()
    const { asking, sent } = await listingOn(w, pages)
    expect<unknown>(await asking).toEqual({
      kind: "listed",
      models: [
        { id: "gpt-a", name: "GPT A", efforts: ["low", "high"], defaultEffort: "high", preferred: false, ...UNSAID, images: true },
        { id: "gpt-b-2026", name: "GPT B", efforts: ["low", "medium"], defaultEffort: "medium", preferred: true, ...UNSAID, images: false },
        { id: "gpt-c", name: "GPT C", efforts: ["medium"], defaultEffort: null, preferred: false, ...UNSAID },
      ],
    })
    expect(sent.map((frame) => frame.method)).toEqual(["initialize", "initialized", "config/read", "model/list", "model/list"])
    expect(sent[2]?.params).toEqual({ cwd: "." })
    expect(sent.slice(3).map((frame) => frame.params)).toEqual([{ limit: 512, includeHidden: false }, { limit: 512, includeHidden: false, cursor: "p2" }])
    const ran = w.processes.ran()[0]!
    expect([ran.args, ran.cwd, Object.fromEntries(ran.env)]).toEqual([["app-server"], "/", { PATH: "/usr/bin", HOME: "/Users/ana", OPENAI_API_KEY: "the-person's-key", GITHUB_TOKEN: "not-named-for-codex" }])
    expect(w.processes.live()).toEqual([])
  })

  test("a refusal, a row Tend cannot name, a model listed twice, an empty list, a page repeated or a list past its pages is unavailable in words", async () => {
    const refused = await listingOn(fake(), (frame) => (frame.method === "model/list" ? { error: { code: -32603, message: "not signed in" } } : pages(frame)))
    expect(await refused.asking).toEqual({ kind: "unavailable", why: "Codex refused model/list: not signed in" })
    const nameless = await listingOn(fake(), (frame) => (frame.method === "model/list" ? { result: { data: [{ displayName: "No id" }], nextCursor: null } } : pages(frame)))
    expect(await nameless.asking).toEqual({ kind: "unavailable", why: "Codex's list of models does not read: model 1 has no usable id" })
    const unnamed = await listingOn(fake(), (frame) => (frame.method === "model/list" ? { result: { data: [{ id: "gpt-x" }], nextCursor: null } } : pages(frame)))
    expect(await unnamed.asking).toEqual({ kind: "unavailable", why: "Codex's list of models does not read: the model gpt-x has no name" })
    const twice = await listingOn(fake(), (frame) => (frame.method === "model/list" ? { result: { data: [ROWS[0], ROWS[0]], nextCursor: null } } : pages(frame)))
    expect(await twice.asking).toEqual({ kind: "unavailable", why: "Codex's list of models does not read: Codex listed gpt-a twice" })
    const repeated = await listingOn(fake(), (frame) => (frame.method === "model/list" ? { result: { data: [], nextCursor: "same" } } : pages(frame)))
    expect(await repeated.asking).toEqual({ kind: "unavailable", why: "Codex's list of models does not read: it repeated a page" })
    const empty = await listingOn(fake(), (frame) => (frame.method === "model/list" ? { result: { data: [], nextCursor: null } } : pages(frame)))
    expect(await empty.asking).toEqual({ kind: "unavailable", why: "Codex listed no models" })
    let page = 0
    const endless = await listingOn(fake(), (frame) => {
      if (frame.method !== "model/list") return pages(frame)
      page += 1
      return { result: { data: [], nextCursor: `page-${page}` } }
    })
    expect(await endless.asking).toEqual({ kind: "unavailable", why: "Codex's list of models ran past 19 pages" })
    expect(endless.sent.filter((frame) => frame.method === "model/list")).toHaveLength(19)
  })

  test("a Codex that is not there, ends first, asks Tend a question, says too much, is too slow, or is no longer wanted is unavailable in words", async () => {
    expect(await codex(fakeWorld(FAKE_START).world, { name: CODEX, executable: EXECUTABLE, homes: "/homes" }).models(new AbortController().signal)).toEqual({ kind: "unavailable", why: `Codex is not at ${EXECUTABLE}` })

    const ending = fake()
    const ended = await listingOn(ending, () => null)
    await ended.program.says.close()
    ending.processes.end(ended.program.group, { kind: "code", code: 1 })
    expect(await ended.asking).toEqual({ kind: "unavailable", why: "Codex ended before it listed its models (exit status 1)" })

    const asking = await listingOn(fake(), () => null)
    await asking.program.says.write(lineBytes(JSON.stringify({ id: 1, method: "item/tool/requestUserInput", params: {} })))
    expect(await asking.asking).toEqual({ kind: "unavailable", why: "Codex asked Tend a question while listing its models" })

    const loud = await listingOn(fake(), () => null)
    await loud.program.says.write(new Uint8Array(MODELS_BYTES_AT_MOST + 1).fill(0x61))
    expect(await loud.asking).toEqual({ kind: "unavailable", why: "Codex said more than 1 MiB without listing its models" })

    const slowly = fake()
    const slow = await listingOn(slowly, () => null)
    await settled(() => slow.sent.length > 0)
    slowly.clock.advance(MODELS_WITHIN_MS)
    expect(await slow.asking).toEqual({ kind: "unavailable", why: "Codex did not list its models within 15 s" })

    const cancel = new AbortController()
    const cancelled = await listingOn(fake(), () => null, cancel.signal)
    cancel.abort()
    expect(await cancelled.asking).toEqual({ kind: "unavailable", why: "the ask for Codex's models was cancelled" })
  })
})

const world = realWorld()
const base = (world.env.var("TMPDIR") ?? "/tmp").replace(/\/+$/, "")
const onStandIn = () => codex(world, { name: CODEX, executable: STAND_IN, homes: "/nonexistent/tend-homes" })

describe("Codex on the stand-in", () => {
  test("a thread that ran a turn is reopened by its token, and one Codex never kept is refused as missing", async () => {
    const root = `${base}/tend-codex-resume-${world.ids.mint()}`
    await world.files.createDirAll(`${root}/work`)
    const end = new AbortController()
    const resuming = (resume: LaunchPlan["resume"]): LaunchPlan => ({ ...plan({}), cwd: `${root}/work`, folder: `${root}/run`, skills: [], mcp: { command: "/nonexistent/tend-helper", args: ["mcp"], env: { TEND_TENDY_TOKEN: SECRET } }, hook: { command: "/nonexistent/tend-helper", args: ["hook"], env: {} }, resume })
    let token = ""
    try {
      const first = await onStandIn().launch(resuming(null), end.signal)
      if (first.kind !== "running") throw new Error(JSON.stringify(first))
      const events = first.running.events()[Symbol.asyncIterator]()
      expect(await first.running.deliver(prompt("hello"))).toEqual({ kind: "taken" })
      for (let event = await events.next(); event.done !== true && event.value.kind !== "turn-ended"; event = await events.next()) {
        if (event.value.kind === "resumable") token = event.value.token
      }
      const again = await onStandIn().launch(resuming({ kind: "continue", token: resumeToken(token) }), end.signal)
      expect(again.kind).toBe("running")
      const lost = await onStandIn().launch(resuming({ kind: "continue", token: resumeToken("thr_00000000-0000-0000-0000-000000000000") }), end.signal)
      expect(lost).toEqual({ kind: "missing", why: "Codex 0.200.0 could not resume its thread thr_00000000-0000-0000-0000-000000000000: no rollout found for thread id thr_00000000-0000-0000-0000-000000000000" })
    } finally {
      end.abort()
      await world.files.remove(root)
      if (token !== "") await rm(`${tmpdir()}/tend-codex-stand-in/${token}`, { force: true })
    }
  }, 30_000)
})

programContract("Codex on the stand-in", () => ({
  program: onStandIn(),
  routes: [route("low"), route("high")],
  world,
  base,
}))
