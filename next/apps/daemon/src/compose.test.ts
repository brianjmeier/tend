import { afterAll, describe, expect, test } from "bun:test"
import { cp, mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

import { GARDENER, ProgramName, startedBy, type Answer, type Json, type TendyId, type TendyLine, type TranscriptPage, type TranscriptRow } from "../../../packages/protocol/src/index"
import { fakeProgram, type FakeProgram } from "../../../packages/programs/src/fake"
import { NONE, type Capabilities } from "../../../packages/programs/src/index"
import { fakeRepo } from "../../../packages/repo/src/fake"
import type { Data } from "../../../packages/view/src/index"
import { FAKE_START, manualClock } from "../../../packages/world/src/fake"
import type { Command, Output, World } from "../../../packages/world/src/index"
import { installForHome } from "../../../packages/world/src/install"
import { realWorld } from "../../../packages/world/src/real"
import { compose, type Composed } from "./compose"
import { BEAT_MS, type Build } from "./loader/index"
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
  const composed = running(await compose({ world, runtime, program, helper: HELPER, build: build(under), report: () => {}, repo: fakeRepo(), holder: "the compose test", under, code, home: await scratch(), system: "macos" }))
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
    expect([idle.body, unknown.body]).toEqual([{ refused: "builder supervises nothing" }, { refused: "no role is called nobody" }])
    expect([(before.body as { kind: string }).kind, picked.body]).toEqual(["done", { supervised: home }])
    expect(JSON.stringify(after.body)).toContain("safety would ask the person about shelf.put")
    expect(tendy).not.toBe(home)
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
        const composed = await compose({ world: realWorld(), runtime, program, helper: HELPER, build: imported, report: () => {}, repo: fakeRepo(), holder: "the compose test", under, code: ACCEPTANCE, home, system: "macos" })
        await runtime.dispose()
        return composed.kind
      }),
    )
    const nothingWritten = await stat(`${home}/.config/tend/daemon`).then(() => "written", () => "untouched")
    expect([refused, nothingWritten]).toEqual([["refused", "refused", "refused", "refused"], "untouched"])
  })
})
