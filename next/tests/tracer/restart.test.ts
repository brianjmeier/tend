import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { chmod, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"

import { lines } from "../../packages/programs/src/claude-code/lines"
import { RoleId, startedBy, type Answer, type TendyLine, type TranscriptPage, type TranscriptRow } from "../../packages/protocol/src/index"
import { CODE, MAIN, PROGRAM, sender, type Sent } from "./daemon"

type Seen = {
  readonly put: Sent
  readonly firstExit: number
  readonly second: { readonly exit: number; readonly said: string; readonly pid: number }
  readonly peek: Sent
  readonly stillServes: Sent
  readonly secondBuilder: string
  readonly firstBuilder: string
  readonly before: readonly TranscriptRow[]
  readonly after: Sent
}

const READS = 200

const exists = (path: string): Promise<boolean> =>
  stat(path).then(
    () => true,
    () => false,
  )

type Running = { readonly daemon: Bun.Subprocess<"ignore", "pipe", "pipe">; readonly send: ReturnType<typeof sender>; readonly app: string }

const daemonOn = async (under: string, program: string): Promise<Running> => {
  const socket = `${under}/tend.sock`
  const daemon = Bun.spawn([process.execPath, MAIN, "--under", under, "--code", CODE, "--program", program], { stdin: "ignore", stdout: "pipe", stderr: "pipe" })
  const first = await lines(daemon.stdout).next()
  if (first.done || !first.value.includes(socket)) throw new Error(`the daemon did not say it listens on ${socket}: ${first.value ?? "it ended"}`)
  return { daemon, send: sender(socket), app: await readFile(`${under}/credentials/app`, "utf8") }
}

const builderOf = async (running: Running, under: string): Promise<{ readonly id: string; readonly token: string }> => {
  const roster = (await running.send("POST", "/v1/rpc/tendies.list", running.app, {})).body as readonly TendyLine[]
  const home = roster.find((tendy) => tendy.parent === null)!
  const answer = (await running.send("POST", "/v1/rpc/tendies.start", running.app, { role: RoleId.spelled("builder"), parent: home.id, brief: "", machine: "local" })).body as Answer
  const started = startedBy(answer)
  if (started === null) throw new Error(`tendies.start did not start a Builder: ${JSON.stringify(answer)}`)
  const tokenFile = `${under}/work/${started}/token`
  for (let reads = 0; reads < READS && !(await exists(tokenFile)); reads += 1) await Bun.sleep(25)
  return { id: started, token: await readFile(tokenFile, "utf8") }
}

const rowsOf = async (running: Running, tendy: string): Promise<readonly TranscriptRow[]> =>
  ((await running.send("POST", "/v1/rpc/tendies.transcript", running.app, { tendy, at: null })).body as TranscriptPage).rows.map((one) => one.row)

const restarted = async (root: string): Promise<Seen> => {
  const under = `${root}/u`
  const program = `${root}/program`
  await writeFile(program, PROGRAM)
  await chmod(program, 0o755)
  const first = await daemonOn(under, program)
  const kept: Bun.Subprocess[] = [first.daemon]
  try {
    const builder = await builderOf(first, under)
    const put = await first.send("POST", "/v1/rpc/tools.call", builder.token, { call: "shelf.put", input: { item: "jam" } })
    await first.send("POST", "/v1/rpc/tendies.say", first.app, { tendy: builder.id, words: "hello" })
    let before = await rowsOf(first, builder.id)
    for (let reads = 0; reads < READS && !before.some((row) => row.kind === "agent"); reads += 1) {
      await Bun.sleep(25)
      before = await rowsOf(first, builder.id)
    }

    const intruder = Bun.spawn([process.execPath, MAIN, "--under", under, "--code", CODE, "--program", program], { stdin: "ignore", stdout: "pipe", stderr: "pipe" })
    kept.push(intruder)
    const exit = await intruder.exited
    const said = await new Response(intruder.stderr).text()
    const stillServes = await first.send("POST", "/v1/rpc/tools.call", builder.token, { call: "shelf.peek", input: {} })

    first.daemon.kill("SIGTERM")
    const firstExit = await first.daemon.exited

    const second = await daemonOn(under, program)
    kept.push(second.daemon)
    const after = await builderOf(second, under)
    const peek = await second.send("POST", "/v1/rpc/tools.call", after.token, { call: "shelf.peek", input: {} })
    const read = await second.send("POST", "/v1/rpc/tendies.transcript", second.app, { tendy: builder.id, at: null })
    second.daemon.kill("SIGTERM")
    await second.daemon.exited
    return { put, stillServes, firstExit, second: { exit, said, pid: first.daemon.pid }, peek, secondBuilder: after.id, firstBuilder: builder.id, before, after: read }
  } finally {
    kept.forEach((one) => one.kill("SIGKILL"))
  }
}

describe("the tracer: what a tool keeps survives a restart", () => {
  let root = ""
  let seen: Seen

  beforeAll(async () => {
    root = await mkdtemp(`${tmpdir()}/tend-restart-`)
    seen = await restarted(root)
  }, 30_000)

  afterAll(async () => {
    await rm(root, { recursive: true, force: true })
  })

  test("a Builder puts jam on the shelf, the daemon stops on SIGTERM, and a Builder started after the restart peeks the jam", () => {
    expect([seen.put, seen.firstExit]).toEqual([{ status: 200, body: { kind: "done", done: { items: ["jam"] } } }, 0])
    expect(seen.peek).toEqual({ status: 200, body: { kind: "done", done: { items: ["jam"] } } })
    expect(seen.secondBuilder).not.toBe(seen.firstBuilder)
  })

  test("a transcript written before the restart is read through tendies.transcript for that Tendy after it, though the roster no longer holds it", () => {
    expect(seen.before).toEqual([
      { kind: "person", words: "hello" },
      { kind: "agent", words: "I heard: hello" },
    ])
    expect(seen.after.status).toBe(200)
    expect((seen.after.body as TranscriptPage).rows.map((one): TranscriptRow => one.row)).toEqual([...seen.before])
  })

  test("a second daemon started on the same folder while the first runs exits non-zero, saying who holds it", () => {
    expect(seen.second.exit).not.toBe(0)
    expect(seen.stillServes).toEqual({ status: 200, body: { kind: "done", done: { items: ["jam"] } } })
    expect(seen.second.said).toContain(`is held by the tend daemon with pid ${seen.second.pid}`)
  })
})
