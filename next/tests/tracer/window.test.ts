import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises"
import { resolve } from "node:path"

import { appName, packApp, PLACE, SHIPS, type AppPacked } from "../../apps/pack/src/app"
import { pack, PROGRAM } from "../../apps/pack/src/index"
import { lines } from "../../packages/programs/src/lines"
import { installUnder } from "../../packages/world/src/install"
import { realWorld } from "../../packages/world/src/real"
import { DAEMON_ENV } from "./daemon"

const REPO = resolve(import.meta.dir, "../../..")
const PROBE = `${REPO}/.cache/cargo/debug/examples/door`
const READS = 400

type Ran = { readonly code: number; readonly out: readonly string[] }

let root = ""
let app = ""
let packed: AppPacked | null = null
const daemons: ReturnType<typeof Bun.spawn>[] = []

const processesIn = (folder: string): readonly string[] =>
  Bun.spawnSync(["ps", "-axo", "pid=,command="]).stdout.toString().split("\n").filter((line) => line.includes(folder) && !line.includes("ps -axo"))

const settled = async (folder: string): Promise<readonly string[]> => {
  for (let reads = 0; reads < READS && processesIn(folder).length > 0; reads += 1) await Bun.sleep(25)
  return processesIn(folder)
}

const started = async (under: string): Promise<ReturnType<typeof Bun.spawn>> => {
  const contents = `${app}/Contents`
  const daemon = Bun.spawn([`${contents}/MacOS/${PROGRAM}`, "--under", under, "--code", `${contents}/Resources/code`, "--ships", `${contents}/Resources/${SHIPS}`], { cwd: root, env: DAEMON_ENV, stdin: "ignore", stdout: "pipe", stderr: "inherit" })
  daemons.push(daemon)
  const first = await lines(daemon.stdout as ReadableStream<Uint8Array>).next()
  if (first.done || !first.value.includes(installUnder(under).socket)) throw new Error(`the packed daemon did not say it listens: ${first.done ? "it ended" : first.value}`)
  return daemon
}

const stopped = async (daemon: ReturnType<typeof Bun.spawn>): Promise<number> => {
  daemon.kill("SIGTERM")
  return daemon.exited
}

const probe = (under: string, args: readonly string[]): ReturnType<typeof Bun.spawn> =>
  Bun.spawn([PROBE, `${app}/Contents/Resources/${PLACE}`, under, ...args], { cwd: root, env: { PATH: "/usr/bin:/bin" }, stdin: "ignore", stdout: "pipe", stderr: "pipe" })

const probed = async (under: string, args: readonly string[]): Promise<Ran> => {
  const child = probe(under, args)
  const [out, code] = await Promise.all([new Response(child.stdout as ReadableStream<Uint8Array>).text(), child.exited])
  return { code, out: out.trim().split("\n") }
}

beforeAll(async () => {
  root = await realpath(await mkdtemp("/tmp/tgw-"))
  const page = Bun.spawnSync([process.execPath, "run", "build:next-app"], { cwd: REPO, env: { ...DAEMON_ENV, NODE_ENV: "production" }, stdout: "pipe", stderr: "pipe" })
  if (page.exitCode !== 0) throw new Error(`the page did not build: ${page.stderr.toString()}`)
  const world = realWorld()
  const built = await pack(world, { repo: REPO, out: `${root}/out`, bun: process.execPath, dirty: true })
  if (built.kind === "refused") throw new Error(built.why)
  packed = await packApp(world, built, { repo: REPO, cargo: Bun.which("cargo"), codesign: "/usr/bin/codesign" })
  if (packed.kind === "refused") throw new Error(packed.why)
  app = packed.app
  const example = Bun.spawnSync(["cargo", "build", "--locked", "--example", "door", "--manifest-path", `${REPO}/next/native/shell/Cargo.toml`, "--target-dir", `${REPO}/.cache/cargo`], { cwd: REPO, stdout: "pipe", stderr: "pipe" })
  if (example.exitCode !== 0) throw new Error(`the bridge's probe did not build: ${example.stderr.toString()}`)
}, 600_000)

afterAll(async () => {
  for (const daemon of daemons) daemon.kill("SIGKILL")
  await Promise.all(daemons.map((daemon) => daemon.exited))
  await rm(root, { recursive: true, force: true })
})

describe("the packed app's daemon, reached by the shell's bridge with no window", () => {
  test("the app is the packed build's, and signed so codesign verifies it deep and strict", async () => {
    expect(app.endsWith(`/${appName({ name: "Tend Gardens", identifier: "dev.tend.gardens" })}`)).toBe(true)
    const verified = Bun.spawnSync(["/usr/bin/codesign", "--verify", "--deep", "--strict", app], { stdout: "pipe", stderr: "pipe" })
    expect([verified.exitCode, verified.stderr.toString()]).toEqual([0, ""])
    expect(JSON.parse(await readFile(`${app}/Contents/Resources/${PLACE}`, "utf8"))).toEqual({ data: "Library/Application Support/dev.tend", socket: "daemon.sock", credential: "credentials/app" })
  })

  test("a call and the data stream go through the bridge; the stream ends when the daemon stops, a stopped daemon is unreachable, and the stream is read again once it is started again", async () => {
    const under = `${root}/u`
    const first = await started(under)
    const called = await probed(under, ["call", "tendies.list", "{}"])
    expect(called).toEqual({ code: 0, out: [JSON.stringify({ kind: "answered", status: 200, body: "[]" })] })
    expect(await probed(under, ["call", "../health", "{}"])).toEqual({ code: 0, out: [JSON.stringify({ kind: "refused", why: '"../health" is not the name of a procedure: words of letters, digits, - and _, joined by single dots, so nothing was sent to the daemon' })] })
    const following = probe(under, ["stream", "data", "0"])
    const heard = lines(following.stdout as ReadableStream<Uint8Array>)
    const firstLine = await heard.next()
    expect(firstLine.done ? "" : firstLine.value).toMatch(/^line \d+$/)
    expect(await stopped(first)).toBe(0)
    const rest: string[] = []
    for await (const line of heard) rest.push(line)
    expect([rest.at(-1), await following.exited]).toEqual([`ended ${JSON.stringify({ kind: "closed" })}`, 0])
    expect(await probed(under, ["call", "tendies.list", "{}"])).toEqual({ code: 0, out: [JSON.stringify({ kind: "unreachable" })] })
    expect(await probed(under, ["stream", "data", "1"])).toEqual({ code: 0, out: [`ended ${JSON.stringify({ kind: "unreachable" })}`] })
    const second = await started(under)
    const again = await probed(under, ["stream", "data", "1"])
    expect(again.code).toBe(0)
    expect(again.out[0]).toMatch(/^line \d+$/)
    expect(again.out[1]).toBe(`ended ${JSON.stringify({ kind: "stopped" })}`)
    expect((await probed(under, ["call", "tendies.list", "{}"])).out).toEqual([JSON.stringify({ kind: "answered", status: 200, body: "[]" })])
    expect(await stopped(second)).toBe(0)
    expect(await settled(root)).toEqual([])
  }, 120_000)
})
