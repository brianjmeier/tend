import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { chmod, cp, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"

import { lines } from "../../packages/programs/src/claude-code/lines"
import { RoleId, startedBy, type Answer, type TendyLine, type TranscriptPage, type TranscriptRow } from "../../packages/protocol/src/index"
import { CODE, MAIN, PROGRAM, sender } from "./daemon"

const GATEKEEPER = `import { defineTool, done, type Gated, type GatedCall, type Ruling, type Tend } from "tend"

type Own = Exclude<Gated, { readonly kind: "tool" }>

const own = async (_tend: Tend, call: GatedCall): Promise<Own | null> => (call.gated.kind === "tool" ? null : call.gated)

const judge = async (_tend: Tend, _call: GatedCall, gated: Own): Promise<Ruling> => {
  if (gated.kind === "program") return { kind: "refuse", reason: \`the hook judged \${gated.tool}, which Tend judges already\` }
  if (gated.line.includes("kept-out")) return { kind: "refuse", reason: "the gatekeeper keeps kept-out out" }
  return { kind: "allow", reason: "the gatekeeper lets it in", words: null }
}

export default defineTool({
  id: "gatekeeper",
  settings: [],
  secrets: [],
  actions: { lets: { says: "What the gatekeeper lets in.", input: {}, onlyReads: true, call: async () => done("lets", "all but kept-out") } },
  listens: [],
  publishes: {},
  supervises: { covers: "owner", supervisors: [{ id: "own-calls", when: own, then: judge }], helpers: [] },
  ended: async () => {},
})
`

const READS = 400

type Seen = {
  readonly picks: readonly string[] | undefined
  readonly rows: readonly TranscriptRow[]
  readonly letIn: boolean
  readonly keptOut: boolean
}

const exists = (path: string): Promise<boolean> => stat(path).then(() => true, () => false)

const gated = async (root: string): Promise<Seen> => {
  const under = `${root}/u`
  const code = `${root}/code`
  const socket = `${under}/tend.sock`
  const program = `${root}/program`
  await cp(CODE, code, { recursive: true })
  await rm(`${code}/tools/safety-review.ts`)
  await rm(`${code}/roles/safety-reviewer.ts`)
  await writeFile(`${code}/tools/gatekeeper.ts`, GATEKEEPER)
  await writeFile(program, PROGRAM)
  await chmod(program, 0o755)
  const daemon = Bun.spawn([process.execPath, MAIN, "--under", under, "--code", code, "--program", program, "--build", "tracer"], { stdin: "ignore", stdout: "pipe", stderr: "inherit" })
  try {
    const first = await lines(daemon.stdout).next()
    if (first.done || !first.value.includes(socket)) throw new Error(`the daemon did not say it listens on ${socket}: ${first.value ?? "it ended"}`)
    const send = sender(socket)
    const app = await readFile(`${under}/credentials/app`, "utf8")
    const home = ((await send("POST", "/v1/rpc/tendies.list", app, {})).body as readonly TendyLine[]).find((tendy) => tendy.parent === null)!
    const answer = (await send("POST", "/v1/rpc/tendies.start", app, { role: RoleId.spelled("builder"), parent: home.id, name: null, brief: "", machine: "local" })).body as Answer
    const builder = startedBy(answer)
    if (builder === null) throw new Error(`tendies.start did not start a Builder: ${JSON.stringify(answer)}`)

    const rows = async (): Promise<readonly TranscriptRow[]> => ((await send("POST", "/v1/rpc/tendies.transcript", app, { tendy: builder, at: null })).body as TranscriptPage).rows.map((one) => one.row)
    const agentRows = async (): Promise<number> => (await rows()).filter((row) => row.kind === "agent").length
    const turn = async (words: string): Promise<void> => {
      const before = await agentRows()
      await send("POST", "/v1/rpc/tendies.say", app, { tendy: builder, words })
      for (let reads = 0; reads < READS && (await agentRows()) === before; reads += 1) await Bun.sleep(25)
    }
    await turn("run `touch let-in`")
    await turn("run `touch kept-out`")
    await turn("put jam on the shelf")
    await turn("run `false`")
    const work = `${under}/work/${builder}`
    const seen = { picks: ((await send("POST", "/v1/rpc/tendies.list", app, {})).body as readonly TendyLine[]).find((tendy) => tendy.id === builder)?.supervisors.map(String), rows: await rows(), letIn: await exists(`${work}/let-in`), keptOut: await exists(`${work}/kept-out`) }
    daemon.kill("SIGTERM")
    await daemon.exited
    return seen
  } finally {
    daemon.kill("SIGKILL")
  }
}

describe("the tracer: the program's own commands wait on Tend's gate through its hook", () => {
  let root = ""
  let seen: Seen

  beforeAll(async () => {
    root = await mkdtemp(`${tmpdir()}/tend-gate-`)
    seen = await gated(root)
  }, 60_000)

  afterAll(async () => {
    await rm(root, { recursive: true, force: true })
  })

  test("nothing is picked over the Builder: the gatekeeper judges it as a tool that supervises every Tendy", () => {
    expect(seen.picks).toEqual([])
  })

  test("a command the gatekeeper allows runs", () => {
    expect(seen.letIn).toBe(true)
    expect(seen.rows.slice(0, 3)).toEqual([
      { kind: "person", words: "run `touch let-in`" },
      { kind: "tool", tool: "command", outcome: "done" },
      { kind: "agent", words: "I ran `touch let-in`." },
    ])
  })

  test("a command the gatekeeper refuses never runs, and its reason reaches the program", () => {
    expect(seen.keptOut).toBe(false)
    expect(seen.rows.slice(3, 5)).toEqual([
      { kind: "person", words: "run `touch kept-out`" },
      { kind: "tool", tool: "command", outcome: "blocked" },
    ])
    const said = seen.rows[5]
    expect(said?.kind === "agent" && said.words).toContain("gatekeeper refused it: the gatekeeper keeps kept-out out")
  })

  test("a call to Tend's own MCP tool skips the hook, so it is judged once, by Tend, and runs", () => {
    expect(seen.rows.slice(6, 9)).toEqual([
      { kind: "person", words: "put jam on the shelf" },
      { kind: "tool", tool: "shelf.put", outcome: "done" },
      { kind: "agent", words: "I put jam on the shelf." },
    ])
  })

  test("a command the gatekeeper allows that runs and exits non-zero reads failed, not done or blocked", () => {
    expect(seen.rows.slice(9)).toEqual([
      { kind: "person", words: "run `false`" },
      { kind: "tool", tool: "command", outcome: "failed" },
      { kind: "agent", words: "I ran `false`, and it failed." },
    ])
  })
})
