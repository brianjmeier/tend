import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { resolve } from "node:path"

import { lines } from "../../packages/programs/src/claude-code/lines"
import { RUNS_HERE, standInSsh } from "../../packages/pipe/src/stand-in-ssh"
import type { Answer, MachineLink, TendyLine } from "../../packages/protocol/src/index"
import { CODE, MAIN, PROGRAM, sender } from "./daemon"

const HELPER = resolve(import.meta.dir, "../../apps/helper/src/main.ts")
const ALIAS = "devbox-host"
const LOOK_MS = 50
const START_WAIT_MS = 40_000
const QUIET_MS = 15_000

type Seen = { readonly pid: number; readonly pgid: number; readonly command: string }

type Home = { readonly daemon: Bun.Subprocess<"ignore", "pipe", "inherit">; send(procedure: string, input: unknown): Promise<unknown> }

let root = ""
let home: Home | null = null
let tendy = ""

const processes = (): readonly Seen[] =>
  Bun.spawnSync(["/bin/ps", "-ax", "-o", "pid=,pgid=,command="]).stdout.toString().split("\n").flatMap((line) => {
    const found = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line)
    return found === null ? [] : [{ pid: Number(found[1]), pgid: Number(found[2]), command: found[3] ?? "" }]
  })

const ours = (): readonly Seen[] => processes().filter((one) => root !== "" && one.command.includes(root))

const farDaemons = (): readonly Seen[] => ours().filter((one) => one.command.includes(MAIN) && one.command.includes("--machine devbox"))

const alive = (pid: number): boolean => processes().some((one) => one.pid === pid)

const until = async <T>(look: () => Promise<T> | T, holds: (seen: T) => boolean, waitMs: number): Promise<T> => {
  const until = Date.now() + waitMs
  let seen = await look()
  while (!holds(seen) && Date.now() < until) {
    await Bun.sleep(LOOK_MS)
    seen = await look()
  }
  return seen
}

const homeUnder = (): string => `${root}/home`
const farUnder = (): string => `${root}/far`

const startHome = async (): Promise<Home> => {
  const daemon = Bun.spawn([process.execPath, MAIN, "--under", homeUnder(), "--code", CODE, "--program", `${root}/program`, "--far", `${root}/far.json`], {
    stdin: "ignore",
    stdout: "pipe",
    stderr: "inherit",
    env: { ...process.env, PATH: `${root}/bin:${process.env.PATH ?? "/usr/bin:/bin"}` },
  })
  const first = await lines(daemon.stdout).next()
  if (first.done || !first.value.includes(`${homeUnder()}/tend.sock`)) throw new Error(`Home did not say it listens: ${first.value ?? "it ended"}`)
  const app = await readFile(`${homeUnder()}/credentials/app`, "utf8")
  const send = sender(`${homeUnder()}/tend.sock`)
  return { daemon, send: async (procedure, input) => (await send("POST", `/v1/rpc/${procedure}`, app, input)).body }
}

const stopHome = async (): Promise<void> => {
  home?.daemon.kill("SIGTERM")
  await home?.daemon.exited
  home = null
}

const running = (): Home => {
  if (home === null) throw new Error("Home is not running")
  return home
}

const links = async (): Promise<readonly MachineLink[]> => (await running().send("machines.links", {})) as readonly MachineLink[]

const linkOf = async (): Promise<string> => (await links()).find((one) => one.machine === "devbox")?.link.kind ?? "none"

const writeLinked = async (value: unknown): Promise<Answer> => (await running().send("settings.write", { tendy, id: "machines.linked", path: [], value })) as Answer

const whyOf = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.why : "")

beforeAll(async () => {
  root = await mkdtemp(`${tmpdir()}/tend-machines-`)
  await mkdir(`${root}/bin`)
  await writeFile(`${root}/bin/ssh`, standInSsh({ [ALIAS]: RUNS_HERE }))
  await chmod(`${root}/bin/ssh`, 0o755)
  await writeFile(`${root}/program`, PROGRAM)
  await chmod(`${root}/program`, 0o755)
  await writeFile(`${root}/far.json`, JSON.stringify({
    helper: [process.execPath, HELPER],
    daemon: [process.execPath, MAIN, "--under", farUnder(), "--code", CODE, "--program", `${root}/program`],
    log: `${root}/far.log`,
    socket: `${farUnder()}/link.sock`,
  }))
  home = await startHome()
  tendy = ((await running().send("tendies.list", {})) as readonly TendyLine[]).find((one) => one.parent === null)!.id
}, 30_000)

afterAll(async () => {
  await stopHome()
  for (const group of new Set(ours().map((one) => one.pgid))) {
    try {
      process.kill(-group, "SIGKILL")
    } catch {
      expect(ours().filter((one) => one.pgid === group)).toEqual([])
    }
  }
  const left = await until(ours, (seen) => seen.length === 0, 5_000)
  await rm(root, { recursive: true, force: true })
  expect(left).toEqual([])
})

describe("the tracer: Home links a second daemon on this Mac, starts it and keeps it started", () => {
  let first = 0

  test("Home told by --far links devbox when machines.linked names it: devbox reads connected, a daemon runs under the far folder as devbox, and no process shows a credential on its command line", async () => {
    expect((await writeLinked({ devbox: ALIAS })).kind).toBe("done")
    expect(await until(linkOf, (kind) => kind === "connected", START_WAIT_MS)).toBe("connected")
    const daemons = farDaemons()
    expect(daemons.map((one) => one.command.includes(`--under ${farUnder()}`))).toEqual([true])
    expect(daemons[0]?.pgid).toBe(daemons[0]?.pid ?? -1)
    expect(ours().filter((one) => /\b[0-9a-f]{64}\b/.test(one.command))).toEqual([])
    first = daemons[0]?.pid ?? 0
  }, 60_000)

  test("the far daemon killed reads down, then connected again, with a new daemon running there", async () => {
    process.kill(first, "SIGKILL")
    expect(await until(linkOf, (kind) => kind === "down", 10_000)).toBe("down")
    expect(await until(linkOf, (kind) => kind === "connected", START_WAIT_MS)).toBe("connected")
    const daemons = farDaemons()
    expect([daemons.length, daemons[0]?.pid === first, alive(first)]).toEqual([1, false, false])
    first = daemons[0]?.pid ?? 0
  }, 60_000)

  test("Home stopped leaves the far daemon running; Home started again on its folder replaces it, and devbox reads connected on the new credential", async () => {
    await stopHome()
    expect(alive(first)).toBe(true)
    home = await startHome()
    expect(await until(linkOf, (kind) => kind === "connected", START_WAIT_MS)).toBe("connected")
    const daemons = farDaemons()
    expect([daemons.length, daemons[0]?.pid === first, alive(first)]).toEqual([1, false, false])
    first = daemons[0]?.pid ?? 0
  }, 60_000)

  test("machines.press Reconnect answers done; Reload and Sync are refused in their words", async () => {
    const press = (verb: string) => running().send("machines.press", { machine: "devbox", verb }) as Promise<Answer>
    const [reconnect, reload, sync] = [await press("reconnect"), await press("reload"), await press("sync")]
    expect([reconnect.kind, whyOf(reload), whyOf(sync)]).toEqual([
      "done",
      "devbox's daemon cannot be reloaded: a daemon on another machine has no reload call yet; Restart starts it again",
      "devbox cannot be synced: this Tend stages no builds on other machines yet",
    ])
  })

  test("devbox taken out of the setting reads none, its daemon keeps running, and once that daemon is gone nothing is started there again", async () => {
    expect((await writeLinked({})).kind).toBe("done")
    expect(await links()).toEqual([])
    expect(alive(first)).toBe(true)
    process.kill(first, "SIGKILL")
    await until(() => alive(first), (up) => !up, 5_000)
    await Bun.sleep(QUIET_MS)
    expect(farDaemons()).toEqual([])
  }, 30_000)

  test("a daemon given --machine without --link-credential-on-input, or handed a line that is no credential, ends saying so", async () => {
    const lone = Bun.spawn([process.execPath, MAIN, "--under", `${root}/lone`, "--code", CODE, "--program", `${root}/program`, "--machine", "devbox"], { stdin: "ignore", stdout: "pipe", stderr: "pipe" })
    const handed = Bun.spawn([process.execPath, MAIN, "--under", `${root}/lone`, "--code", CODE, "--program", `${root}/program`, "--machine", "devbox", "--link-credential-on-input"], { stdin: new TextEncoder().encode("not a credential\n"), stdout: "pipe", stderr: "pipe" })
    const said = await Promise.all([lone, handed].map(async (one) => [await one.exited, await new Response(one.stderr).text(), await new Response(one.stdout).text()] as const))
    expect(said.map(([exit]) => exit)).toEqual([2, 2])
    expect(said[0]?.[1]).toContain("--machine and --link-credential-on-input are given together or not at all")
    expect(said[1]?.[1]).toContain("reads the link's credential as the first line of the input, and the first line is not one")
    expect(said.map(([, , out]) => out)).toEqual(["", ""])
  })
})
