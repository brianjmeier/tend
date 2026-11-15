import { afterAll, describe, expect, test } from "bun:test"
import { cp, mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

import { GARDENER, ProgramName, startedBy, type Answer, type Json, type TendyId, type TendyLine, type TranscriptPage, type TranscriptRow } from "../../../packages/protocol/src/index"
import { fakeProgram, type FakeProgram } from "../../../packages/programs/src/fake"
import { CredentialName, NONE, WindowName, type Capabilities, type Route } from "../../../packages/programs/src/index"
import { fakeRepo } from "../../../packages/repo/src/fake"
import type { Data } from "../../../packages/view/src/index"
import { FAKE_START, manualClock, type ManualClock } from "../../../packages/world/src/fake"
import type { Command, Output, World } from "../../../packages/world/src/index"
import { installForHome } from "../../../packages/world/src/install"
import { realWorld } from "../../../packages/world/src/real"
import { compose, NO_MODEL_SETTINGS, type Composed, type ModelSettings } from "./compose"
import { BEAT_MS, type Build } from "./loader/index"
import { ANYTHING, LadderName, REST, stampOf } from "./models/index"
import { realBuild } from "./loader/real"
import { TOKEN_VARIABLE } from "./runs/index"
import { createDaemonRuntime } from "./scope/daemon-runtime"

const ACCEPTANCE = resolve(import.meta.dir, "../../../tests/acceptance/code")
const SDK = { tend: resolve(import.meta.dir, "../../../packages/tend/src/index.ts") }
const imported: Build = async (_code, entries) => ({ kind: "built", modules: new Map(await Promise.all(entries.map(async (entry) => [entry, await import(entry)] as const))) })
const HELPER = { command: "/stand-in/bun", args: ["/stand-in/helper/main.ts"] }
const MODEL_ARGUMENTS: Readonly<Record<string, Json>> = { shelf_put: { item: "jam" } }
const folders: string[] = []

afterAll(async () => {
  await Promise.all(folders.map((folder) => rm(folder, { recursive: true, force: true })))
})

const scratch = async (): Promise<string> => {
  const folder = await mkdtemp(join(tmpdir(), "tend-daemon-"))
  folders.push(folder)
  return folder
}

const ended = (code: number): Output => ({ exit: { kind: "code", code }, stdout: new Uint8Array(), stderr: new Uint8Array() })

const helperStandIn = (real: World): World => {
  const run = async (cmd: Command, signal: AbortSignal | null): Promise<Output> => {
    if (cmd.program !== HELPER.command) return real.processes.run(cmd, signal)
    const socket = cmd.args[cmd.args.indexOf("--socket") + 1]!
    const token = cmd.env.find(([name]) => name === TOKEN_VARIABLE)?.[1] ?? ""
    const message = JSON.parse(new TextDecoder().decode(cmd.stdin)) as { params: { name: string; arguments: Json } }
    const sent = { ...message, params: { ...message.params, arguments: MODEL_ARGUMENTS[message.params.name] ?? message.params.arguments } }
    const answer = await real.http.send(
      { method: "POST", url: "http://tend/v1/mcp", socket, headers: [["authorization", `Bearer ${token}`], ["content-type", "application/json"]], body: new TextEncoder().encode(JSON.stringify(sent)) },
      signal,
    )
    if (answer.kind !== "response" || answer.status !== 200) return ended(2)
    const reply = JSON.parse(new TextDecoder().decode(answer.body)) as { result: { isError: boolean } }
    return ended(reply.result.isError ? 1 : 0)
  }
  return { ...real, processes: { ...real.processes, run } }
}

type Daemon = {
  readonly under: string
  readonly socket: string
  readonly app: string
  readonly program: FakeProgram
  stop(): Promise<void>
}

const running = (composed: Composed): Extract<Composed, { readonly kind: "running" }> => {
  if (composed.kind === "refused") throw new Error(composed.why)
  return composed
}

const started = async (): Promise<Daemon> => startedOn(helperStandIn(realWorld()), ACCEPTANCE, () => imported, NONE)

const startedOn = async (world: World, code: string, build: (under: string) => Build, can: Capabilities): Promise<Daemon> => {
  const under = await scratch()
  const runtime = createDaemonRuntime()
  const program = fakeProgram(ProgramName.spelled("stand-in"), can, world)
  const composed = running(await compose({ world, runtime, program, helper: HELPER, build: build(under), report: () => {}, repo: fakeRepo(), holder: "the compose test", under, code, home: await scratch(), system: "macos", models: NO_MODEL_SETTINGS }))
  const app = new TextDecoder().decode(await world.files.read(composed.credential))
  return { under, socket: composed.socket, app, program, stop: () => runtime.dispose() }
}

const send = async (daemon: Daemon, method: "GET" | "POST", path: string, credential: string | null, body: Json) => {
  const answer = await realWorld().http.send(
    {
      method,
      url: `http://tend${path}`,
      socket: daemon.socket,
      headers: credential === null ? [] : [["authorization", `Bearer ${credential}`]],
      body: method === "GET" ? new Uint8Array() : new TextEncoder().encode(JSON.stringify(body)),
    },
    null,
  )
  if (answer.kind !== "response") throw new Error(`${path} was not answered: ${answer.why}`)
  return { status: answer.status, body: JSON.parse(new TextDecoder().decode(answer.body)) as Json }
}

const rpc = async (daemon: Daemon, procedure: string, credential: string | null, input: Json) => send(daemon, "POST", `/v1/rpc/${procedure}`, credential, input)

const rowsOf = async (daemon: Daemon, tendy: TendyId): Promise<readonly TranscriptRow[]> =>
  ((await rpc(daemon, "tendies.transcript", daemon.app, { tendy, at: null })).body as unknown as TranscriptPage).rows.map((one) => one.row)

const firstData = async (daemon: Daemon): Promise<{ readonly sequence: number; readonly data: Data }> => {
  const response = await fetch("http://tend/v1/data/stream", { unix: daemon.socket, headers: { authorization: `Bearer ${daemon.app}` } })
  const reader = response.body!.getReader()
  let text = ""
  while (!text.includes("\n")) text += new TextDecoder().decode((await reader.read()).value)
  await reader.cancel()
  return JSON.parse(text.slice(0, text.indexOf("\n")))
}

const until = async <T>(look: () => Promise<T>, holds: (seen: T) => boolean): Promise<T> => {
  let seen = await look()
  for (let tries = 0; tries < 500 && !holds(seen); tries += 1) {
    await new Promise((resolve) => setTimeout(resolve, 5))
    seen = await look()
  }
  return seen
}

const startBuilder = async (daemon: Daemon): Promise<TendyId> => {
  const listed = (await rpc(daemon, "tendies.list", daemon.app, {})).body as unknown as readonly TendyLine[]
  const home = listed.find((tendy) => tendy.parent === null)!
  const answer = await rpc(daemon, "tendies.start", daemon.app, { role: "builder", parent: home.id, brief: "", machine: "local" })
  const started = startedBy(answer.body as Answer)
  if (started === null) throw new Error(JSON.stringify(answer.body))
  return started
}

const tendyToken = (daemon: Daemon, at: number): string => daemon.program.launches()[at]!.mcp.env[TOKEN_VARIABLE]!

describe("the composed daemon, over its socket", () => {
  test("answers health, and keeps its app credential where only the person reads it", async () => {
    const daemon = await started()
    const health = await send(daemon, "GET", "/v1/health", null, null)
    const mode = (await stat(join(daemon.under, "credentials/app"))).mode & 0o777
    await daemon.stop()
    expect([health.status, (health.body as { status: string }).status, mode]).toEqual([200, "ready", 0o600])
  })

  test("a Builder started under Home stands under it in the data stream, wearing builder", async () => {
    const daemon = await started()
    const tendy = await startBuilder(daemon)
    const { data } = await firstData(daemon)
    await daemon.stop()
    const home = data.tendies.find((one) => one.parent === null)!
    const builder = data.tendies.find((one) => one.id === tendy)!
    expect([home.role, builder.parent, builder.role, builder.board.template.id, data.roles.map((role): string => role.id)] as readonly unknown[]).toEqual([GARDENER, home.id, "builder", "garden", ["gardener", "builder", "fixer", "reviewer", "safety"]])
  })

  test("words said reach the program; the transcript holds them once, a shelf.put row done and the agent's words once, from exactly one run", async () => {
    const daemon = await started()
    const tendy = await startBuilder(daemon)
    daemon.program.play([{ kind: "call", tool: "shelf_put" }, { kind: "say", text: "jam is on the shelf" }])
    const said = await rpc(daemon, "tendies.say", daemon.app, { tendy, words: "put jam on the shelf" })
    const transcript = await until(
      () => rowsOf(daemon, tendy),
      (rows) => rows.some((row) => row.kind === "agent"),
    )
    const launches = daemon.program.launches().length
    await daemon.stop()
    expect([(said.body as { kind: string }).kind, launches]).toEqual(["done", 1])
    expect(transcript).toEqual([
      { kind: "person", words: "put jam on the shelf" },
      { kind: "tool", tool: "shelf.put", outcome: "done" },
      { kind: "agent", words: "jam is on the shelf" },
    ])
  })

  const during = async (can: Capabilities) => {
    const free = Promise.withResolvers<void>()
    const real = helperStandIn(realWorld())
    const held: World = { ...real, processes: { ...real.processes, run: async (cmd, signal) => { await free.promise; return real.processes.run(cmd, signal) } } }
    const daemon = await startedOn(held, ACCEPTANCE, () => imported, can)
    const tendy = await startBuilder(daemon)
    daemon.program.play([{ kind: "call", tool: "shelf_put" }])
    await rpc(daemon, "tendies.say", daemon.app, { tendy, words: "put jam on the shelf" })
    await until(async () => (await rpc(daemon, "tendies.state", daemon.app, { tendy })).body as { kind: string }, (state) => state.kind === "working")
    const second = (await rpc(daemon, "tendies.say", daemon.app, { tendy, words: "and the honey" })).body as unknown as Answer
    free.resolve()
    const rows = await until(() => rowsOf(daemon, tendy), (seen) => seen.filter((row) => row.kind === "person").length === 2 && seen.some((row) => row.kind === "tool"))
    const modes = daemon.program.deliveries().map((one) => one.mode)
    await daemon.stop()
    return { second, modes, persons: rows.filter((row) => row.kind === "person") }
  }

  test("words said while a turn runs are steered in by a program that steers, and show once (R-664)", async () => {
    const { second, modes, persons } = await during({ ...NONE, steer: true })
    expect([second.kind, modes]).toEqual(["done", ["prompt", "steer"]])
    expect(persons).toEqual([{ kind: "person", words: "put jam on the shelf" }, { kind: "person", words: "and the honey" }])
  })

  test("words said while a turn runs in a program that takes nothing more are answered queued, go in as its next turn, and show once (R-664)", async () => {
    const { second, modes, persons } = await during(NONE)
    expect([second.kind, modes]).toEqual(["queued", ["prompt", "prompt"]])
    expect(persons).toEqual([{ kind: "person", words: "put jam on the shelf" }, { kind: "person", words: "and the honey" }])
  })

  test("the call was the Tendy's: tools.call as it peeks the jam, and a call its role does not pick is denied", async () => {
    const daemon = await started()
    const tendy = await startBuilder(daemon)
    daemon.program.play([{ kind: "call", tool: "shelf_put" }])
    await rpc(daemon, "tendies.say", daemon.app, { tendy, words: "put jam on the shelf" })
    await until(() => rowsOf(daemon, tendy), (rows) => rows.some((row) => row.kind === "tool"))
    const token = tendyToken(daemon, 0)
    const peek = await rpc(daemon, "tools.call", token, { call: "shelf.peek", input: {} })
    const count = await rpc(daemon, "tools.call", token, { call: "shelf.count", input: {} })
    await daemon.stop()
    expect(peek.body).toEqual({ kind: "done", done: { items: ["jam"] } })
    expect((count.body as { refusal: { kind: { kind: string } } }).refusal.kind.kind).toBe("denied")
  })

  test("refuses a request with no credential, a made-up one, and a Tendy's credential where only the app may go", async () => {
    const daemon = await started()
    const tendy = await startBuilder(daemon)
    const token = tendyToken(daemon, 0)
    const answers = await Promise.all([
      rpc(daemon, "tools.call", null, { call: "shelf.peek", input: {} }),
      rpc(daemon, "tools.call", "0".repeat(64), { call: "shelf.peek", input: {} }),
      rpc(daemon, "tendies.transcript", token, { tendy, at: null }),
      send(daemon, "POST", "/v1/mcp", null, { jsonrpc: "2.0", id: 1, method: "tools/list" }),
    ])
    await daemon.stop()
    expect(answers.map((answer) => answer.status)).toEqual([401, 401, 401, 401])
  })

  test("judges a Tendy's own program call at gate.judge by the Tendy's credential alone, refusing it while no supervisor is picked", async () => {
    const daemon = await started()
    await startBuilder(daemon)
    const token = tendyToken(daemon, 0)
    const call = { tool: "Bash", input: { command: "bun test" }, call: "command", subject: "bun test", cwd: daemon.under }
    const answers = await Promise.all([
      rpc(daemon, "gate.judge", token, call),
      rpc(daemon, "gate.judge", token, { ...call, subject: null }),
      rpc(daemon, "gate.judge", token, { tool: "Read", input: {}, call: "read", subject: ".", cwd: daemon.under }),
      rpc(daemon, "gate.judge", daemon.app, call),
      rpc(daemon, "gate.judge", null, call),
    ])
    await daemon.stop()
    expect(answers.map((answer) => answer.status)).toEqual([200, 200, 200, 401, 401])
    expect(answers.slice(0, 3).map((answer) => (answer.body as { kind: string }).kind)).toEqual(["refuse", "refuse", "refuse"])
    expect((answers[0]!.body as { reason: string }).reason).toContain("no supervisor is picked over builder 1")
  })

  test("a supervisor picked over a Tendy with tendies.supervise judges the Tendy's calls; a role that supervises nothing, or an unknown one, is not picked", async () => {
    const daemon = await started()
    const tendy = await startBuilder(daemon)
    const home = ((await rpc(daemon, "tendies.list", daemon.app, {})).body as unknown as readonly TendyLine[]).find((one) => one.parent === null)!.id
    const idle = await rpc(daemon, "tendies.supervise", daemon.app, { tendy: home, supervisors: ["builder"] })
    const unknown = await rpc(daemon, "tendies.supervise", daemon.app, { tendy: home, supervisors: ["nobody"] })
    const before = await rpc(daemon, "tools.call", tendyToken(daemon, 0), { call: "shelf.put", input: { item: "jam" } })
    const picked = await rpc(daemon, "tendies.supervise", daemon.app, { tendy: home, supervisors: ["safety"] })
    const after = await rpc(daemon, "tools.call", tendyToken(daemon, 0), { call: "shelf.put", input: { item: "jam" } })
    await daemon.stop()
    expect([idle.body, unknown.body]).toEqual([
      { kind: "refused", refusal: { kind: { kind: "invalid" }, why: "builder supervises nothing" } },
      { kind: "refused", refusal: { kind: { kind: "unknown", closest: expect.any(Array) }, why: "no role is called nobody" } },
    ])
    expect([(before.body as { kind: string }).kind, picked.body]).toEqual(["done", { kind: "done", done: { supervised: home } }])
    expect(JSON.stringify(after.body)).toContain("safety would ask the person about shelf.put")
    expect(tendy).not.toBe(home)
  })

  test("tendies.end ends a Tendy the person started: its run stops, its credential opens nothing and it leaves the list; Home's Tendy is not ended", async () => {
    const daemon = await started()
    const tendy = await startBuilder(daemon)
    const home = ((await rpc(daemon, "tendies.list", daemon.app, {})).body as unknown as readonly TendyLine[]).find((one) => one.parent === null)!.id
    const token = tendyToken(daemon, 0)
    const ended = await rpc(daemon, "tendies.end", daemon.app, { tendy, why: "done with it" })
    const again = await rpc(daemon, "tendies.end", daemon.app, { tendy, why: "done with it" })
    const homeEnd = await rpc(daemon, "tendies.end", daemon.app, { tendy: home, why: "tidy up" })
    const call = await rpc(daemon, "tools.call", token, { call: "shelf.peek", input: {} })
    const listed = ((await rpc(daemon, "tendies.list", daemon.app, {})).body as unknown as readonly TendyLine[]).map((one) => one.id)
    await daemon.stop()
    expect([ended.body, (again.body as { refusal: { kind: { kind: string } } }).refusal.kind.kind, (homeEnd.body as { refusal: { kind: { kind: string } } }).refusal.kind.kind]).toEqual([{ kind: "done", done: { ended: tendy } }, "gone", "denied"])
    expect([call.status, listed]).toEqual([401, [home]])
  })

  test("speaks MCP to a Tendy: its role's tools are listed by their MCP names", async () => {
    const daemon = await started()
    await startBuilder(daemon)
    const listed = await send(daemon, "POST", "/v1/mcp", tendyToken(daemon, 0), { jsonrpc: "2.0", id: 1, method: "tools/list" })
    await daemon.stop()
    expect((listed.body as { result: { tools: { name: string }[] } }).result.tools.map((tool) => tool.name)).toEqual(["crew_start", "crew_mail", "shelf_peek", "shelf_put"])
  })

  test("stopping the daemon stops the run, so its credential opens nothing, and removes the socket", async () => {
    const daemon = await started()
    await startBuilder(daemon)
    await daemon.stop()
    const socket = await stat(daemon.socket).then(() => "there", () => "gone")
    const after = await realWorld().http.send({ method: "GET", url: "http://tend/v1/health", socket: daemon.socket, headers: [], body: new Uint8Array() }, null)
    expect([socket, after.kind]).toEqual(["gone", "unreachable"])
  })
})

describe("the composed daemon, while its code changes", () => {
  test("a Builder started before a reload is still there wearing builder, and lists and calls the new code on its next call", async () => {
    const code = await scratch()
    await cp(ACCEPTANCE, code, { recursive: true })
    const clock = manualClock(FAKE_START)
    const daemon = await startedOn({ ...helperStandIn(realWorld()), clock }, code, (under) => realBuild(`${under}/builds`, SDK), NONE)
    const tendy = await startBuilder(daemon)
    const token = tendyToken(daemon, 0)
    const names = async (): Promise<readonly string[]> =>
      ((await send(daemon, "POST", "/v1/mcp", token, { jsonrpc: "2.0", id: 1, method: "tools/list" })).body as { result: { tools: { name: string }[] } }).result.tools.map((tool) => tool.name)
    const count = async (): Promise<Json> => (await rpc(daemon, "tools.call", token, { call: "shelf.count", input: {} })).body
    const before = [await names(), await count()]
    const role = `${code}/roles/builder.ts`
    await writeFile(role, (await readFile(role, "utf8")).replace('"shelf.put"]', '"shelf.put", "shelf.count"]'))
    clock.advance(BEAT_MS)
    const after = await until(names, (listed) => listed.includes("shelf_count"))
    const counted = await count()
    const listed = (await rpc(daemon, "tendies.list", daemon.app, {})).body as unknown as readonly TendyLine[]
    await daemon.stop()
    expect(before).toEqual([["crew_start", "crew_mail", "shelf_peek", "shelf_put"], expect.objectContaining({ kind: "refused" })])
    expect([after, counted]).toEqual([["crew_start", "crew_mail", "shelf_peek", "shelf_put", "shelf_count"], { kind: "done", done: { count: 0 } }])
    expect(listed.filter((one) => one.id === tendy).map((one): string => one.role)).toEqual(["builder"])
  })
})

describe("where the daemon may run", () => {
  test("refuses a folder inside ~/.config/tend or the installed app's support folder, even through a link", async () => {
    const home = await scratch()
    const support = installForHome(home, "macos").dataDir
    await mkdir(`${home}/.config/tend`, { recursive: true })
    await mkdir(support, { recursive: true })
    const elsewhere = await scratch()
    await symlink(support, `${elsewhere}/looks-fine`)
    const refused = await Promise.all(
      [`${home}/.config/tend/daemon`, `${support}/next`, `${elsewhere}/looks-fine/under`, "relative/folder"].map(async (under) => {
        const runtime = createDaemonRuntime()
        const program = fakeProgram(ProgramName.spelled("stand-in"), NONE, realWorld())
        const composed = await compose({ world: realWorld(), runtime, program, helper: HELPER, build: imported, report: () => {}, repo: fakeRepo(), holder: "the compose test", under, code: ACCEPTANCE, home, system: "macos", models: NO_MODEL_SETTINGS })
        await runtime.dispose()
        return composed.kind
      }),
    )
    const nothingWritten = await stat(`${home}/.config/tend/daemon`).then(() => "written", () => "untouched")
    expect([refused, nothingWritten]).toEqual([["refused", "refused", "refused", "refused"], "untouched"])
  })
})

describe("the composed daemon moves a Tendy when its route is spent", () => {
  const STAND_IN = ProgramName.spelled("stand-in")
  const rung = (name: string): Route => ({ program: STAND_IN, credential: { kind: "home", name: CredentialName.spelled(name) }, model: null, effort: null })
  const FIRST = rung("first")
  const SECOND = rung("second")
  const RESET_MS = 10 * 60_000
  const settings: ModelSettings = {
    ladders: () => [
      { name: LadderName.spelled("agents"), rungs: [FIRST, SECOND], returnOnReset: true, onRefusal: null, serves: [REST] },
      { name: LadderName.spelled("solo"), rungs: [FIRST], returnOnReset: true, onRefusal: null, serves: [] },
    ],
    fenceOf: () => ANYTHING,
    credentials: () => [FIRST, SECOND].map((route) => ({ account: { program: route.program, credential: route.credential }, resets: [] })),
  }

  const laddered = async (): Promise<Daemon & { readonly clock: ManualClock }> => {
    const under = await scratch()
    const clock = manualClock(FAKE_START)
    const world = { ...helperStandIn(realWorld()), clock }
    const runtime = createDaemonRuntime()
    const program = fakeProgram(STAND_IN, NONE, world)
    const composed = running(await compose({ world, runtime, program, helper: HELPER, build: imported, report: () => {}, repo: fakeRepo(), holder: "the compose test", under, code: ACCEPTANCE, home: await scratch(), system: "macos", models: settings }))
    const app = new TextDecoder().decode(await world.files.read(composed.credential))
    return { under, socket: composed.socket, app, program, clock, stop: () => runtime.dispose() }
  }

  const spentFirst = async (daemon: Daemon): Promise<TendyId> => {
    const tendy = await startBuilder(daemon)
    daemon.program.play([{ kind: "refused", refusal: { kind: "spent", window: WindowName.spelled("five_hour"), resets: stampOf(FAKE_START + RESET_MS), reason: null } }])
    daemon.program.play([{ kind: "say", text: "carried on" }])
    await rpc(daemon, "tendies.say", daemon.app, { tendy, words: "build it" })
    await until(() => rowsOf(daemon, tendy), (rows) => rows.some((row) => row.kind === "agent"))
    return tendy
  }

  const answered = async (daemon: Daemon, tendy: TendyId, words: string, answer: string): Promise<readonly TranscriptRow[]> => {
    daemon.program.play([{ kind: "say", text: answer }])
    await rpc(daemon, "tendies.say", daemon.app, { tendy, words })
    return until(() => rowsOf(daemon, tendy), (rows) => rows.some((row) => row.kind === "agent" && row.words === answer))
  }

  test("a spent first rung moves the Tendy to the second, and its next words are answered there", async () => {
    const daemon = await laddered()
    const tendy = await spentFirst(daemon)
    const rows = await answered(daemon, tendy, "and the tests", "tests pass")
    const routes = daemon.program.launches().map((plan) => plan.route)
    const resumed = daemon.program.launches()[1]?.resume?.kind
    await daemon.stop()
    expect([routes, resumed]).toEqual([[FIRST, SECOND], "continue"])
    expect(rows.slice(-2)).toEqual([{ kind: "person", words: "and the tests" }, { kind: "agent", words: "tests pass" }])
    expect(rows.filter((row) => row.kind === "note").map((row) => (row.kind === "note" ? row.words : ""))).toEqual([
      "Tend moved this conversation from stand-in on the account first to stand-in on the account second: stand-in on the account first is spent.",
    ])
  })

  test("a Tendy that moved climbs back when the first rung frees, and its next words are answered there", async () => {
    const daemon = await laddered()
    const tendy = await spentFirst(daemon)
    daemon.clock.advance(RESET_MS)
    await until(async () => daemon.program.launches().length, (launched) => launched === 3)
    const rows = await answered(daemon, tendy, "and the tests", "tests pass on first")
    const routes = daemon.program.launches().map((plan) => plan.route)
    await daemon.stop()
    expect(routes).toEqual([FIRST, SECOND, FIRST])
    expect(rows.slice(-3).map((row) => (row.kind === "note" ? row.words : row))).toEqual([
      "Tend moved this conversation from stand-in on the account second to stand-in on the account first: stand-in on the account first is free again.",
      { kind: "person", words: "and the tests" },
      { kind: "agent", words: "tests pass on first" },
    ])
  })

  test("a pinned Tendy keeps to its ladder: spent there it holds, launches nothing new, and is asked again on the same rung at the reset", async () => {
    const daemon = await laddered()
    const tendy = await startBuilder(daemon)
    const pinned = await rpc(daemon, "tendies.pin", daemon.app, { tendy, ladder: "solo" })
    daemon.program.play([{ kind: "refused", refusal: { kind: "spent", window: WindowName.spelled("five_hour"), resets: stampOf(FAKE_START + RESET_MS), reason: null } }])
    await rpc(daemon, "tendies.say", daemon.app, { tendy, words: "build it" })
    await until(() => rowsOf(daemon, tendy), (rows) => rows.some((row) => row.kind === "person"))
    await new Promise((resolve) => setTimeout(resolve, 20))
    const held = [daemon.program.launches().length, daemon.program.deliveries().length]
    daemon.program.play([{ kind: "say", text: "after the reset" }])
    daemon.clock.advance(RESET_MS)
    const rows = await until(() => rowsOf(daemon, tendy), (seen) => seen.some((row) => row.kind === "agent"))
    const unpinned = await rpc(daemon, "tendies.unpin", daemon.app, { tendy })
    const routes = daemon.program.launches().map((plan) => plan.route)
    await daemon.stop()
    expect([(pinned.body as { kind: string }).kind, held, routes]).toEqual(["done", [1, 1], [FIRST]])
    expect([rows.at(-1), daemon.program.deliveries().map((one) => one.text), unpinned.body]).toEqual([{ kind: "agent", words: "after the reset" }, ["build it", "build it"], { kind: "done", done: { unpinned: "solo", by: { kind: "person" } } }])
  })

  test("with no ladders, as main.ts composes it, a Tendy starts on its program's own sign-in and a spent turn moves it nowhere", async () => {
    const daemon = await started()
    const tendy = await startBuilder(daemon)
    daemon.program.play([{ kind: "refused", refusal: { kind: "spend-limit" } }])
    await rpc(daemon, "tendies.say", daemon.app, { tendy, words: "build it" })
    await until(() => rowsOf(daemon, tendy), (rows) => rows.some((row) => row.kind === "person"))
    await new Promise((resolve) => setTimeout(resolve, 20))
    const routes = daemon.program.launches().map((plan) => plan.route)
    await daemon.stop()
    expect(routes).toEqual([{ program: STAND_IN, credential: { kind: "own" }, model: null, effort: null }])
  })
})
