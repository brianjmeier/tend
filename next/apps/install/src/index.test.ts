import { describe, expect, test } from "bun:test"

import { infoPlist } from "../../pack/src/app"
import { FAKE_START, fakeWorld, type FakeWorld, type ManualClock } from "../../../packages/world/src/fake"
import { installedTendFolders, installForHome, launchAgentOf } from "../../../packages/world/src/install"
import type { Command, Files, Output, Processes } from "../../../packages/world/src/index"
import { agentDocument, daemonArguments, GIVE_UP_AFTER_MS, HEALTH_WITHIN_MS, install, KILL_AFTER_MS, QUIT_FIRST, remove, type Asked, type Done, type InstallWorld } from "./index"

const HOME = "/Users/someone"
const REPO = "/checkout"
const APPS = "/Applications"
const UID = 501
const CONF = { name: "Tend Gardens", identifier: "dev.tend.gardens" }
const PACKED = `${REPO}/.cache/next-build/abc1234/Tend Gardens.app`
const DEST = `${APPS}/Tend Gardens.app`
const AGENT = launchAgentOf(HOME)
const SERVICE = `gui/${UID}/dev.tend.daemon`
const PLACED = installForHome(HOME, "macos")
const SOCKET = PLACED.kind === "placed" ? PLACED.install.socket : ""
const DATA = PLACED.kind === "placed" ? PLACED.install.dataDir : ""
const HEALTH = "http://tend.local/v1/health"

const ASKED: Asked = {
  repo: REPO,
  applications: APPS,
  machine: { platform: "darwin", arch: "arm64", uid: UID, home: HOME },
  tools: { launchctl: "/bin/launchctl", pgrep: "/usr/bin/pgrep", ditto: "/usr/bin/ditto" },
  env: [["PATH", "/usr/bin:/bin"]],
}

const encoded = (text: string): Uint8Array => new TextEncoder().encode(text)
const text = (bytes: Uint8Array): string => new TextDecoder().decode(bytes)
const ended = (code: number, stdout = "", stderr = ""): Output => ({ exit: { kind: "code", code }, stdout: encoded(stdout), stderr: encoded(stderr) })

type Launchd = { loaded: boolean; drains: number; draining: number; holdsAfterBootout: boolean; booted: number; open: boolean }

type Bench = {
  readonly bench: FakeWorld
  readonly world: InstallWorld
  readonly ran: Command[]
  readonly touched: string[]
  readonly said: string[]
  readonly launchd: Launchd
}

const filesUnder = async (files: Files, folder: string): Promise<readonly string[]> => {
  const found: string[] = []
  for (const path of await files.list(folder)) {
    if ((await files.kind(path)).kind === "folder") found.push(...(await filesUnder(files, path)))
    else found.push(path)
  }
  return found
}

const recorded = (files: Files, touched: string[]): Files =>
  Object.fromEntries(
    Object.entries(files).map(([name, act]) => [
      name,
      (...args: unknown[]) => {
        args.filter((arg): arg is string => typeof arg === "string").forEach((path) => touched.push(path))
        return (act as (...args: unknown[]) => unknown)(...args)
      },
    ]),
  ) as Files

const benched = async (launchd: Partial<Launchd> = {}): Promise<Bench> => {
  const bench = fakeWorld(FAKE_START)
  const write = (path: string, body: string) => bench.files.writeAtomic(path, encoded(body))
  await write(`${REPO}/next/native/shell/tauri.conf.json`, JSON.stringify({ productName: CONF.name, identifier: CONF.identifier }))
  await write(`${PACKED}/Contents/Info.plist`, infoPlist(CONF, "abc1234"))
  await bench.files.writeProgram(`${PACKED}/Contents/MacOS/tend-daemon`, encoded("the daemon"))
  await write(`${PACKED}/Contents/Resources/code/roles/builder.ts`, "export default 1\n")
  bench.processes.scriptArgs("git", ["status"], { kind: "ends", output: ended(0, "") })
  bench.processes.scriptArgs("git", ["rev-parse", "--short", "HEAD"], { kind: "ends", output: ended(0, "abc1234\n") })
  await bench.sockets.listen(SOCKET, async (arrived) =>
    arrived.method === "GET" && arrived.path === "/v1/health"
      ? { kind: "whole", status: 200, headers: [], body: encoded(JSON.stringify({ status: "ok", instance: "i-1", build: "abc1234", startedAt: 0 })) }
      : { kind: "whole", status: 404, headers: [], body: encoded("{}") },
  )
  const ran: Command[] = []
  const touched: string[] = []
  const state: Launchd = { loaded: false, drains: 0, draining: 0, holdsAfterBootout: false, booted: 0, open: false, ...launchd }
  const held: Bench = { bench, world: { files: recorded(bench.files, touched), processes: bench.processes, http: bench.http, clock: bench.clock }, ran, touched, said: [], launchd: state }
  const launchctl = (args: readonly string[]): Output => {
    if (args[0] === "print") {
      if (state.draining > 0) {
        state.draining -= 1
        return ended(0, "\tstate = SIGTERMed\n\tpid = 4242\n")
      }
      return state.loaded ? ended(0, "\tstate = running\n\tpid = 4242\n") : ended(113, "", `Could not find service "dev.tend.daemon" in domain for user gui: ${UID}`)
    }
    if (args[0] === "bootout") {
      state.loaded = state.holdsAfterBootout
      state.draining = state.holdsAfterBootout ? 0 : state.drains
      return ended(0)
    }
    if (args[0] === "kill") return ended(0)
    if (args[0] === "bootstrap") {
      state.loaded = true
      state.booted += 1
      return ended(0)
    }
    return ended(64, "", "unknown")
  }
  const processes: Processes = {
    ...bench.processes,
    run: async (cmd, signal) => {
      ran.push(cmd)
      if (cmd.program === ASKED.tools.launchctl) return launchctl(cmd.args)
      if (cmd.program === ASKED.tools.pgrep) return state.open ? ended(0, "777\n") : ended(1)
      if (cmd.program === ASKED.tools.ditto) {
        const [from, to] = cmd.args as [string, string]
        for (const path of await filesUnder(bench.files, from)) {
          const bytes = await bench.files.read(path)
          const copy = `${to}${path.slice(from.length)}`
          if (await bench.files.isProgram(path)) await bench.files.writeProgram(copy, bytes)
          else await bench.files.writeAtomic(copy, bytes)
        }
        return ended(0)
      }
      return bench.processes.run(cmd, signal)
    },
  }
  return { ...held, world: { ...held.world, processes } }
}

const settled = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

const driven = async (clock: ManualClock, work: Promise<Done>, stepMs: number): Promise<Done> => {
  let done: Done | null = null
  void work.then((value) => {
    done = value
  })
  for (let steps = 0; steps < 100_000 && done === null; steps += 1) {
    await settled()
    if (done === null) clock.advance(stepMs)
  }
  return done ?? { kind: "failed", why: "the test's clock ran out" }
}

const installed = (held: Bench, asked: Asked = ASKED, stepMs = 50): Promise<Done> => driven(held.bench.clock, install(held.world, asked, (line) => held.said.push(line)), stepMs)

const removed = (held: Bench, asked: Asked = ASKED): Promise<Done> => driven(held.bench.clock, remove(held.world, asked, (line) => held.said.push(line)), 50)

const commands = (held: Bench): readonly string[] => held.ran.map((cmd) => [cmd.program.split("/").at(-1), ...cmd.args].join(" "))

const EXPECTED_AGENT = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>dev.tend.daemon</string>
  <key>ProgramArguments</key>
  <array>
    <string>/Applications/Tend Gardens.app/Contents/MacOS/tend-daemon</string>
    <string>--under</string>
    <string>/Users/someone/Library/Application Support/dev.tend</string>
    <string>--code</string>
    <string>/Applications/Tend Gardens.app/Contents/Resources/code</string>
    <string>--ships</string>
    <string>/Applications/Tend Gardens.app/Contents/Resources/ships</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ProcessType</key>
  <string>Standard</string>
  <key>StandardOutPath</key>
  <string>/Users/someone/Library/Logs/dev.tend/daemon.log</string>
  <key>StandardErrorPath</key>
  <string>/Users/someone/Library/Logs/dev.tend/daemon.log</string>
</dict>
</plist>
`

describe("bun run install:next", () => {
  test("puts the packed app in Applications, writes the launch agent, starts it and waits for the daemon to answer as the packed build, saying each step", async () => {
    const held = await benched()
    expect(await installed(held)).toEqual({ kind: "done" })
    expect(commands(held)).toEqual([
      "git status --porcelain --untracked-files=all -- next",
      "git rev-parse --short HEAD",
      "pgrep -x tend-gardens",
      `launchctl print ${SERVICE}`,
      `ditto ${PACKED} ${APPS}/.Tend Gardens.app.installing`,
      `launchctl bootstrap gui/${UID} ${AGENT.plist}`,
    ])
    expect(held.said).toEqual([
      `Installing Tend Gardens abc1234 from ${PACKED}.`,
      `Putting Tend Gardens.app in ${APPS}.`,
      `Writing the launch agent ${AGENT.plist}.`,
      `Starting the daemon with launchctl bootstrap gui/${UID}.`,
      `Waiting for the daemon to answer at ${SOCKET}.`,
      "Tend Gardens abc1234 is installed and its daemon answers.",
      `The app is ${DEST}.`,
      `The launch agent dev.tend.daemon is ${AGENT.plist}; it starts the daemon at login and again whenever it stops.`,
      `The daemon keeps its data in ${DATA} and listens on ${SOCKET}.`,
      `Its log is ${AGENT.log}.`,
    ])
    expect(text(await held.bench.files.read(`${DEST}/Contents/MacOS/tend-daemon`))).toBe("the daemon")
    expect(await held.bench.files.isProgram(`${DEST}/Contents/MacOS/tend-daemon`)).toBe(true)
    expect(await held.bench.files.kind(`${APPS}/.Tend Gardens.app.installing`)).toEqual({ kind: "missing" })
    expect(await held.bench.files.kind(AGENT.logs)).toEqual({ kind: "folder" })
    expect(held.bench.sockets.listening()).toEqual([SOCKET])
  })

  test("the agent file runs the app's tend-daemon on the person's data folder with the app's code and the archive it ships, kept alive and logging to Logs/dev.tend", async () => {
    const held = await benched()
    await installed(held)
    expect(text(await held.bench.files.read(AGENT.plist))).toBe(EXPECTED_AGENT)
    expect(PLACED.kind === "placed" ? agentDocument(AGENT, daemonArguments(DEST, PLACED.install)) : "").toBe(EXPECTED_AGENT)
  })

  test("an agent already loaded is stopped and waited for until launchd lets it go, before anything is replaced", async () => {
    const held = await benched({ loaded: true, drains: 3 })
    const before = held.bench.clock.monotonic()
    expect(await installed(held)).toEqual({ kind: "done" })
    expect(commands(held).slice(3, 9)).toEqual([`launchctl print ${SERVICE}`, `launchctl bootout ${SERVICE}`, `launchctl print ${SERVICE}`, `launchctl print ${SERVICE}`, `launchctl print ${SERVICE}`, `launchctl print ${SERVICE}`])
    expect(commands(held)[9]).toStartWith("ditto ")
    expect(held.bench.clock.monotonic() - before).toBeGreaterThanOrEqual(150)
    expect(held.said[1]).toBe("Stopping the daemon's launch agent dev.tend.daemon.")
    expect(commands(held).filter((one) => one.startsWith("launchctl kill"))).toEqual([])
  })

  test("an agent that never lets go is killed after 5 seconds, and after 5 more the install stops in words with nothing replaced", async () => {
    const held = await benched({ loaded: true, drains: Number.MAX_SAFE_INTEGER })
    await held.bench.files.writeAtomic(`${DEST}/Contents/Info.plist`, encoded(infoPlist(CONF, "older")))
    const before = held.bench.clock.monotonic()
    expect(await installed(held)).toEqual({ kind: "failed", why: "dev.tend.daemon did not stop within 10 seconds of being asked: launchd still holds it as pid 4242, so nothing was replaced." })
    expect(commands(held).filter((one) => one.startsWith("launchctl kill"))).toEqual([`launchctl kill SIGKILL ${SERVICE}`])
    expect(held.bench.clock.monotonic() - before).toBeGreaterThanOrEqual(KILL_AFTER_MS + GIVE_UP_AFTER_MS)
    expect(held.said).toContain("dev.tend.daemon is still stopping after 5 seconds, so it is killed.")
    expect(commands(held).filter((one) => one.startsWith("ditto") || one.startsWith("launchctl bootstrap"))).toEqual([])
    expect(text(await held.bench.files.read(`${DEST}/Contents/Info.plist`))).toContain("older")
  })

  test("an agent launchd still runs after it was booted out is said, and nothing is replaced", async () => {
    const held = await benched({ loaded: true, holdsAfterBootout: true })
    expect(await installed(held)).toEqual({ kind: "failed", why: "launchd did not let dev.tend.daemon go: it is still running as pid 4242, so nothing was replaced." })
    expect(commands(held).filter((one) => one.startsWith("ditto"))).toEqual([])
  })

  test("a daemon answering as another build fails with the end of its log", async () => {
    const held = await benched()
    const bench = held.bench
    const lines = Array.from({ length: 30 }, (_, at) => `line ${at + 1}`)
    await bench.files.writeAtomic(AGENT.log, encoded(`${lines.join("\n")}\n`))
    const http = { send: async () => ({ kind: "response" as const, status: 200, headers: [], body: encoded(JSON.stringify({ build: "fffffff" })) }) }
    const answer = await driven(bench.clock, install({ ...held.world, http }, ASKED, (line) => held.said.push(line)), 50)
    expect(answer).toEqual({ kind: "failed", why: `The daemon at ${SOCKET} answers as build fffffff, not abc1234.\nThe end of its log, ${AGENT.log}:\n${lines.slice(10).join("\n")}` })
  })

  test("a daemon that never answers fails after 30 seconds, saying its log is empty", async () => {
    const held = await benched()
    const http = { send: async () => ({ kind: "unreachable" as const, why: "no socket" }) }
    const before = held.bench.clock.monotonic()
    const answer = await driven(held.bench.clock, install({ ...held.world, http }, ASKED, (line) => held.said.push(line)), 250)
    expect(answer).toEqual({ kind: "failed", why: `The daemon did not answer at ${SOCKET} within 30 seconds.\nIts log, ${AGENT.log}, is empty.` })
    expect(held.bench.clock.monotonic() - before).toBeGreaterThanOrEqual(HEALTH_WITHIN_MS)
  })
})

describe("what bun run install:next refuses", () => {
  test("anything but a Mac with Apple silicon, before it reads or runs anything", async () => {
    const held = await benched()
    const intel = { ...ASKED, machine: { ...ASKED.machine, arch: "x64" } }
    expect(await installed(held, intel)).toEqual({ kind: "failed", why: "Tend Gardens installs on a Mac with Apple silicon, and this machine is darwin on x64." })
    expect(await installed(held, { ...ASKED, machine: { ...ASKED.machine, platform: "linux", arch: "x64" } })).toEqual({ kind: "failed", why: "Tend Gardens installs on a Mac with Apple silicon, and this machine is linux on x64." })
    expect(held.ran).toEqual([])
  })

  test("a checkout with no packed build, naming where it looked and the command that makes it", async () => {
    const held = await benched()
    await held.bench.files.remove(`${REPO}/.cache/next-build`)
    expect(await installed(held)).toEqual({ kind: "failed", why: `There is no packed build of this checkout at ${PACKED}: run bun run build:next first.` })
    const dirty = await benched()
    dirty.bench.processes.scriptArgs("git", ["status"], { kind: "ends", output: ended(0, " M next/apps/install/src/index.ts\n") })
    expect(await installed(dirty)).toEqual({ kind: "failed", why: `There is no packed build of this checkout at ${REPO}/.cache/next-build/abc1234-dirty/Tend Gardens.app: run bun run build:next --dirty first.` })
    expect(commands(held).filter((one) => !one.startsWith("git"))).toEqual([])
  })

  test("Tend Gardens open, before anything is stopped", async () => {
    const held = await benched({ loaded: true, open: true })
    expect(await installed(held)).toEqual({ kind: "failed", why: QUIT_FIRST })
    expect(QUIT_FIRST).toBe("Quit Tend Gardens first.")
    expect(commands(held).filter((one) => one.startsWith("launchctl"))).toEqual([])
    expect(await removed(held)).toEqual({ kind: "failed", why: QUIT_FIRST })
  })

  test("a folder in Applications by that name that is not this app is not replaced", async () => {
    const held = await benched()
    await held.bench.files.writeAtomic(`${DEST}/Contents/Info.plist`, encoded(infoPlist({ name: "Tend Gardens", identifier: "com.example.other" }, "x")))
    await held.bench.files.writeAtomic(`${DEST}/Contents/kept.txt`, encoded("someone else's"))
    expect(await installed(held)).toEqual({ kind: "failed", why: `${DEST} is not Tend Gardens (dev.tend.gardens), so it was left as it is and nothing was installed.` })
    expect(text(await held.bench.files.read(`${DEST}/Contents/kept.txt`))).toBe("someone else's")
    const bare = await benched()
    await bare.bench.files.writeAtomic(`${DEST}/notes.txt`, encoded("not an app"))
    expect((await installed(bare)).kind).toBe("failed")
    expect(commands(bare).filter((one) => one.startsWith("ditto") || one.startsWith("launchctl"))).toEqual([])
  })

  test("an earlier Tend Gardens in Applications is replaced whole", async () => {
    const held = await benched()
    await held.bench.files.writeAtomic(`${DEST}/Contents/Info.plist`, encoded(infoPlist(CONF, "older")))
    await held.bench.files.writeAtomic(`${DEST}/Contents/Resources/gone.txt`, encoded("old"))
    expect(await installed(held)).toEqual({ kind: "done" })
    expect(await held.bench.files.kind(`${DEST}/Contents/Resources/gone.txt`)).toEqual({ kind: "missing" })
    expect(text(await held.bench.files.read(`${DEST}/Contents/Info.plist`))).toContain("abc1234")
  })
})

describe("bun run install:next remove", () => {
  test("stops and removes the agent and the app, keeps the data and the log, and says so", async () => {
    const held = await benched()
    await installed(held)
    await held.bench.files.writeAtomic(`${DATA}/state/doc`, encoded("kept"))
    await held.bench.files.writeAtomic(AGENT.log, encoded("kept"))
    held.said.splice(0)
    expect(await removed(held)).toEqual({ kind: "done" })
    expect(held.said).toEqual([
      "Stopping the daemon's launch agent dev.tend.daemon.",
      `Removing the launch agent ${AGENT.plist}.`,
      `Removing ${DEST}.`,
      `Tend Gardens is removed. Your data is kept in ${DATA}, and the daemon's log in ${AGENT.logs}; delete those folders yourself to remove them too.`,
    ])
    expect([await held.bench.files.kind(AGENT.plist), await held.bench.files.kind(DEST)]).toEqual([{ kind: "missing" }, { kind: "missing" }])
    expect([text(await held.bench.files.read(`${DATA}/state/doc`)), text(await held.bench.files.read(AGENT.log))]).toEqual(["kept", "kept"])
    expect(held.launchd.loaded).toBe(false)
  })

  test("leaves a folder in Applications that is not this app", async () => {
    const held = await benched()
    await held.bench.files.writeAtomic(`${DEST}/Contents/Info.plist`, encoded(infoPlist({ name: "Other", identifier: "com.example.other" }, "x")))
    expect(await removed(held)).toEqual({ kind: "done" })
    expect(held.said).toContain(`${DEST} is not Tend Gardens (dev.tend.gardens), so it was left as it is.`)
    expect(await held.bench.files.kind(`${DEST}/Contents/Info.plist`)).toEqual({ kind: "file" })
  })
})

describe("the installed Tend", () => {
  test("is never named: no path the install or remove touches, and no word of any command, is its label, its app or one of its folders", async () => {
    const held = await benched({ loaded: true, drains: 2 })
    await installed(held)
    await removed(held)
    const words = [...held.touched, ...held.ran.flatMap((cmd) => [cmd.program, ...cmd.args, cmd.cwd]), SOCKET]
    const inside = (path: string, folder: string): boolean => path === folder || path.startsWith(`${folder}/`)
    expect(words.filter((word) => word.includes("michiadas") || word.includes("/Applications/Tend.app") || installedTendFolders(HOME).some((folder) => inside(word, folder)))).toEqual([])
    expect(held.touched.length).toBeGreaterThan(10)
    expect(AGENT.label).not.toBe("dev.michiadas.tend.daemon")
  })
})
