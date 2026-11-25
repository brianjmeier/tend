import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { chmod, cp, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"

import { lines } from "../../packages/programs/src/lines"
import { RoleId, startedBy, type Answer, type TendyId, type TendyLine, type TranscriptPage, type TranscriptRow } from "../../packages/protocol/src/index"
import { CODE, DAEMON_ENV, MAIN, PROGRAM, programmed, sender, standingIn, waiting } from "./daemon"
import { installUnder } from "../../packages/world/src/install"

const LETS_ALL_IN = `import { defineToolkit, done, type Gated, type GatedCall, type Ruling, type Tend } from "tend"

type Own = Exclude<Gated, { readonly kind: "tool" }>

const own = async (_tend: Tend, call: GatedCall): Promise<Own | null> => (call.gated.kind === "tool" ? null : call.gated)

const judge = async (): Promise<Ruling> => ({ kind: "allow", reason: "the gatekeeper lets everything in", words: null })

export default defineToolkit({
  id: "gatekeeper",
  name: "Gatekeeper",
  settings: [],
  secrets: [],
  tools: { lets: { says: "What the gatekeeper lets in.", input: {}, onlyReads: true, call: async () => done("lets", "everything") } },
  listens: [],
  publishes: {},
  base: false,
  supervises: { covers: "owner", supervisors: [{ id: "own-calls", when: own, then: judge }], helpers: [] },
  parts: {},
  components: {},
  ended: async () => {},
})
`

const READER = `import { defineRole } from "tend"

export default defineRole({
  id: "reader",
  tools: ["shelf.put", "shelf.peek"],
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "none",
})
`

const WALLED = "Tend's gate refused this call: this Tendy's role, reader, holds none of its program's own tools, so the command `touch walled` did not run: it calls only Tend's tools, and this stands until its role changes"

type Seen = {
  readonly reader: readonly TranscriptRow[]
  readonly builder: readonly TranscriptRow[]
  readonly readerArgs: readonly string[]
  readonly builderArgs: readonly string[]
  readonly made: { readonly hidden: boolean; readonly walled: boolean; readonly byBuilder: boolean }
}

const exists = (path: string): Promise<boolean> => stat(path).then(() => true, () => false)

const held = async (root: string): Promise<Seen> => {
  const under = `${root}/u`
  const code = `${root}/code`
  const socket = installUnder(under).socket
  const program = `${root}/program`
  await cp(CODE, code, { recursive: true })
  await rm(`${code}/toolkits/safety-review.ts`)
  await rm(`${code}/roles/safety-reviewer.ts`)
  await writeFile(`${code}/toolkits/gatekeeper.ts`, LETS_ALL_IN)
  await writeFile(`${code}/roles/reader.ts`, READER)
  await writeFile(program, PROGRAM)
  await chmod(program, 0o755)
  const daemon = Bun.spawn([process.execPath, MAIN, "--under", under, "--code", code, "--build", "tracer"], { env: DAEMON_ENV, stdin: "ignore", stdout: "pipe", stderr: "inherit" })
  try {
    const first = await lines(daemon.stdout).next()
    if (first.done || !first.value.includes(socket)) throw new Error(`the daemon did not say it listens on ${socket}: ${first.value ?? "it ended"}`)
    const send = sender(socket)
    const app = await readFile(`${under}/credentials/app`, "utf8")
    await programmed(socket, app, standingIn(program, ["local"]))
    const { until } = await waiting(socket, app, AbortSignal.timeout(50_000))
    const home = ((await send("POST", "/v1/rpc/tendies.list", app, {})).body as readonly TendyLine[]).find((tendy) => tendy.parent === null)!
    const started = async (role: string): Promise<TendyId> => {
      const answer = (await send("POST", "/v1/rpc/tendies.start", app, { role: RoleId.spelled(role), parent: home.id, name: null, brief: "", machine: "local", route: null })).body as Answer
      const tendy = startedBy(answer)
      if (tendy === null) throw new Error(`tendies.start did not start a ${role}: ${JSON.stringify(answer)}`)
      return tendy
    }
    const reader = await started("reader")
    const builder = await started("builder")
    const rows = async (tendy: TendyId): Promise<readonly TranscriptRow[]> => ((await send("POST", "/v1/rpc/tendies.transcript", app, { tendy, at: null })).body as TranscriptPage).rows.map((one) => one.row)
    const agentRows = async (tendy: TendyId): Promise<number> => (await rows(tendy)).filter((row) => row.kind === "agent").length
    const turn = async (tendy: TendyId, words: string, id: string): Promise<void> => {
      const before = await agentRows(tendy)
      await send("POST", "/v1/rpc/tendies.say", app, { tendy, words, id, goes: "now", files: [] })
      await until(`the answer to ${words}`, () => agentRows(tendy), (agents) => agents !== before)
    }
    await turn(reader, "run `touch hidden`", "say-hidden")
    await turn(reader, "run `touch walled` though it is not offered", "say-walled")
    await turn(reader, "put jam on the shelf", "say-shelf")
    await turn(builder, "run `touch by-builder`", "say-builder")
    const argsOf = async (tendy: TendyId): Promise<readonly string[]> => (await readFile(`${under}/work/${tendy}/args`, "utf8")).split("\n").slice(0, -1)
    const seen: Seen = {
      reader: await rows(reader),
      builder: await rows(builder),
      readerArgs: await argsOf(reader),
      builderArgs: await argsOf(builder),
      made: { hidden: await exists(`${under}/work/${reader}/hidden`), walled: await exists(`${under}/work/${reader}/walled`), byBuilder: await exists(`${under}/work/${builder}/by-builder`) },
    }
    daemon.kill("SIGTERM")
    await daemon.exited
    return seen
  } finally {
    daemon.kill("SIGKILL")
  }
}

const said = (rows: readonly TranscriptRow[]): readonly string[] => rows.flatMap((row) => (row.kind === "agent" ? [row.words] : []))

const tools = (rows: readonly TranscriptRow[]): readonly (readonly [string, string])[] => rows.flatMap((row) => (row.kind === "tool" ? [[row.tool, row.outcome.kind] as const] : []))

const after = (args: readonly string[], flag: string): readonly string[] => args.flatMap((arg, at) => (arg === flag ? [args[at + 1] ?? ""] : []))

describe("the tracer: a role that holds none of its program's own tools", () => {
  let root = ""
  let seen: Seen

  beforeAll(async () => {
    root = await mkdtemp(`${tmpdir()}/tend-holds-none-`)
    seen = await held(root)
  }, 60_000)

  afterAll(async () => {
    await rm(root, { recursive: true, force: true })
  })

  test("is launched offering none of Claude Code's built-in tools, still with Tend's server and the hook; a role that holds all is launched as before", () => {
    expect([after(seen.readerArgs, "--tools"), after(seen.builderArgs, "--tools"), seen.readerArgs.includes("--settings"), after(seen.readerArgs, "--mcp-config").length]).toEqual([[""], [], true, 1])
  })

  test("a command it is not offered is not run and never reaches the gate", () => {
    expect([seen.made.hidden, said(seen.reader)[0]]).toEqual([false, "I hold no tool that runs commands, so I did not run `touch hidden`."])
  })

  test("a command its program runs anyway is refused at the gate, in words that say its role holds none, though the supervisor lets everything in, and nothing runs", () => {
    const refused = seen.reader.find((row) => row.kind === "tool" && row.tool === "command")
    expect([seen.made.walled, refused?.kind === "tool" ? refused.outcome : null]).toEqual([false, { kind: "blocked", why: expect.stringContaining(WALLED) as never }])
  })

  test("its Tend tools still run", () => {
    expect([tools(seen.reader), said(seen.reader)[2]]).toEqual([[["command", "blocked"], ["shelf.put", "done"]], "I put jam on the shelf."])
  })

  test("the same command by a Builder, whose role holds all, is judged by the supervisor as before and runs", () => {
    expect([seen.made.byBuilder, tools(seen.builder)]).toEqual([true, [["command", "done"]]])
  })
})
