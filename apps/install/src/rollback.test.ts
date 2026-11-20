import { describe, expect, test } from "bun:test"

import { BUILD_KEY, infoPlist } from "../../pack/src/app"
import { BuildId, type Json } from "../../../packages/protocol/src/index"
import { FAKE_START, fakeWorld, type FakeWorld, type ManualClock } from "../../../packages/world/src/fake"
import { FileError, type Command, type Files, type Output, type Processes } from "../../../packages/world/src/index"
import { installForHome, launchAgentOf } from "../../../packages/world/src/install"
import { beforeSlotOf, openBuildWriter, parsePartKey, type PartKey } from "../../daemon/src/state/index"
import type { InstallWorld } from "./index"
import { rollback, type RollbackAsked, type Said } from "./rollback"

const HOME = "/Users/someone"
const REPO = "/checkout"
const APPS = "/Applications"
const UID = 501
const CONF = { name: "Tend Gardens", identifier: "dev.tend.gardens" }
const APP = `${APPS}/Tend Gardens.app`
const AGENT = launchAgentOf(HOME)
const SERVICE = `gui/${UID}/dev.tend.daemon`
const PLACED = installForHome(HOME, "macos")
const DATA = PLACED.kind === "placed" ? PLACED.install.dataDir : ""
const STATE = `${DATA}/state`
const PREVIOUS = `${DATA}/installs/previous/Tend Gardens.app`
const A = BuildId.spelled("0.1.4+aaaaaaa")
const B = BuildId.spelled("0.1.5+bbbbbbb")
const SLOT = beforeSlotOf(STATE, A)
const ASIDE = `${STATE}/rolled-back-${B}`
const ROLLED_BACK = `${DATA}/installs/rolled-back/Tend Gardens-${B}.app`
const QUIT = `if application id "${CONF.identifier}" is running then tell application id "${CONF.identifier}" to quit`

const ASKED: RollbackAsked = {
  repo: REPO,
  applications: APPS,
  machine: { platform: "darwin", arch: "arm64", uid: UID, home: HOME },
  tools: { launchctl: "/bin/launchctl", pgrep: "/usr/bin/pgrep", ditto: "/usr/bin/ditto", osascript: "/usr/bin/osascript", open: "/usr/bin/open" },
  env: [["PATH", "/usr/bin:/bin"]],
}

const encoded = (text: string): Uint8Array => new TextEncoder().encode(text)
const text = (bytes: Uint8Array): string => new TextDecoder().decode(bytes)
const ended = (code: number, stdout = "", stderr = ""): Output => ({ exit: { kind: "code", code }, stdout: encoded(stdout), stderr: encoded(stderr) })
const key = (name: string): PartKey => parsePartKey(name) as PartKey

type Launchd = { loaded: boolean; holdsAfterBootout: boolean; booted: number; refusesBootstrap: boolean }

type Bench = {
  readonly bench: FakeWorld
  readonly world: InstallWorld
  readonly ran: Command[]
  readonly out: string[]
  readonly err: string[]
  readonly launchd: Launchd
  failRename(to: string): void
}

const written = async (fake: FakeWorld, build: BuildId, values: readonly (readonly [string, Json])[]): Promise<void> => {
  const opened = await openBuildWriter(fake.world, STATE, `build ${build}`, build)
  if (opened.kind !== "opened") throw new Error(JSON.stringify(opened))
  for (const [name, value] of values) await opened.writer.commit(() => new Map([[key(name), value]]))
  await opened.writer.close()
}

const appAt = async (fake: FakeWorld, path: string, build: string): Promise<void> => {
  await fake.files.writeAtomic(`${path}/Contents/Info.plist`, encoded(infoPlist(CONF, build)))
  await fake.files.writeProgram(`${path}/Contents/MacOS/tend-gardens`, encoded(`the window of ${build}`))
}

const tree = async (files: Files, path: string): Promise<Record<string, string>> => {
  const found = await files.kind(path)
  if (found.kind === "missing") return {}
  if (found.kind === "file") return { [path]: text(await files.read(path)) }
  const nested = await Promise.all((await files.list(path)).map((child) => tree(files, child)))
  return Object.assign({}, ...nested)
}

const benched = async (launchd: Partial<Launchd> = {}): Promise<Bench> => {
  const bench = fakeWorld(FAKE_START)
  await bench.files.writeAtomic(`${REPO}/native/shell/tauri.conf.json`, encoded(JSON.stringify({ productName: CONF.name, identifier: CONF.identifier })))
  await written(bench, A, [["notes/a", "by A"]])
  await written(bench, B, [["notes/a", "by B"], ["notes/b", "by B"], ["notes/c", "by B"], ["notes/d", "by B"], ["notes/e", "by B"]])
  await appAt(bench, APP, B)
  await appAt(bench, PREVIOUS, A)
  const ran: Command[] = []
  const state: Launchd = { loaded: true, holdsAfterBootout: false, booted: 0, refusesBootstrap: false, ...launchd }
  const launchctl = (args: readonly string[]): Output => {
    if (args[0] === "print") return state.loaded ? ended(0, "\tstate = running\n\tpid = 4242\n") : ended(113, "", "Could not find service")
    if (args[0] === "bootout") {
      state.loaded = state.holdsAfterBootout
      return ended(0)
    }
    if (args[0] === "kill") return ended(0)
    if (args[0] === "bootstrap") {
      if (state.refusesBootstrap) return ended(5, "", "Bootstrap failed: 5: Input/output error")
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
      if (cmd.program === ASKED.tools.osascript || cmd.program === ASKED.tools.open) return ended(0)
      return bench.processes.run(cmd, signal)
    },
  }
  let failing: string | null = null
  const files: Files = {
    ...bench.files,
    rename: async (from, to) => {
      if (failing !== null && to === failing) {
        failing = null
        throw new FileError("other", to, "the disk refused this move")
      }
      ran.push({ program: "rename", args: [from, to], cwd: "/", env: [], stdin: new Uint8Array() })
      await bench.files.rename(from, to)
    },
  }
  return {
    bench,
    world: { files, processes, http: bench.http, clock: bench.clock },
    ran,
    out: [],
    err: [],
    launchd: state,
    failRename: (to) => {
      failing = to
    },
  }
}

const settled = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

const driven = async (clock: ManualClock, work: Promise<number>): Promise<number> => {
  let done: number | null = null
  void work.then((value) => {
    done = value
  })
  for (let steps = 0; steps < 100_000 && done === null; steps += 1) {
    await settled()
    if (done === null) clock.advance(50)
  }
  return done ?? -1
}

const rolled = (held: Bench, args: readonly string[], asked: RollbackAsked = ASKED): Promise<number> => {
  const say: Said = (to, line) => (to === "out" ? held.out : held.err).push(line)
  return driven(held.bench.clock, rollback(held.world, asked, args, say))
}

const steps = (held: Bench): readonly string[] =>
  held.ran.map((cmd) => (cmd.program === "rename" ? `move ${cmd.args[0]} -> ${cmd.args[1]}` : [cmd.program.split("/").at(-1), ...cmd.args].join(" ")))

const PLAN = [
  `bun run rollback:gardens returns this Mac to Tend Gardens ${A} from ${B}.`,
  `  The state document goes back from revision 6 to revision 1, written by Tend Gardens ${A}.`,
  `  Conversations and changes made under Tend Gardens ${B} will be lost from the app; they stay on disk in ${ASIDE}.`,
]

const docOf = async (files: Files, dir: string): Promise<Record<string, Json>> => {
  const index = JSON.parse(text(await files.read(`${dir}/state.json`))) as { readonly parts: Record<string, string> }
  const values: Record<string, Json> = {}
  for (const [name, hash] of Object.entries(index.parts)) values[name] = JSON.parse(text(await files.read(`${dir}/parts/${hash}.json`))) as Json
  return values
}

describe("bun run rollback:gardens (from apps/cli/src/rollback.ts)", () => {
  test("without --yes it prints the plan and the way to go ahead, and nothing moves", async () => {
    const held = await benched()
    const before = await tree(held.bench.files, "/")
    expect(await rolled(held, [])).toBe(1)
    expect(held.out).toEqual([...PLAN, "Run bun run rollback:gardens --yes to go ahead."])
    expect(held.err).toEqual([])
    expect(held.ran).toEqual([])
    expect(await tree(held.bench.files, "/")).toEqual(before)
  })

  test("with --yes: the window quits, the agent is booted out and waited for, the apps trade places, the kept document is back with the newer one beside it, the agent is booted in and the app opened, in that order", async () => {
    const held = await benched()
    const newer = await tree(held.bench.files, `${STATE}/state.json`)
    expect(await rolled(held, ["--yes"])).toBe(0)
    expect(held.err).toEqual([])
    expect(steps(held)).toEqual([
      `osascript -e ${QUIT}`,
      `launchctl print ${SERVICE}`,
      `launchctl bootout ${SERVICE}`,
      `launchctl print ${SERVICE}`,
      `move ${APP} -> ${ROLLED_BACK}`,
      `move ${PREVIOUS} -> ${APP}`,
      `move ${SLOT}/state.json -> ${STATE}/state.json`,
      `launchctl bootstrap gui/${UID} ${AGENT.plist}`,
      `open ${APP}`,
    ])
    expect(held.out).toEqual([
      ...PLAN,
      "Stopping the daemon's launch agent dev.tend.daemon.",
      `Returned Tend Gardens ${A} to ${APP}; Tend Gardens ${B} is at ${ROLLED_BACK}.`,
      `Moved state.json.1 aside as ${ASIDE}/state.json.1.`,
      `Moved state.json.2 aside as ${ASIDE}/state.json.2.`,
      `Moved state.json.3 aside as ${ASIDE}/state.json.3.`,
      `Restored the state document Tend Gardens ${A} kept; the one Tend Gardens ${B} wrote is beside it in ${ASIDE}.`,
    ])
    const files = held.bench.files
    expect(text(await files.read(`${APP}/Contents/Info.plist`))).toContain(`<key>${BUILD_KEY}</key>\n  <string>${A}</string>`)
    expect(text(await files.read(`${ROLLED_BACK}/Contents/Info.plist`))).toContain(`<string>${B}</string>`)
    expect(await docOf(files, STATE)).toEqual({ "notes/a": "by A" })
    expect(JSON.parse(text(await files.read(`${STATE}/state.json`))).build).toBe(A)
    expect((await tree(files, `${ASIDE}/state.json`))[`${ASIDE}/state.json`]).toBe(newer[`${STATE}/state.json`]!)
    expect(await docOf(files, ASIDE)).toEqual({ "notes/a": "by B", "notes/b": "by B", "notes/c": "by B", "notes/d": "by B", "notes/e": "by B" })
    expect((await files.list(STATE)).map((path) => path.slice(STATE.length + 1))).toEqual(["parts", `rolled-back-${B}`, "state.json", "writer.lock"])
    expect((await files.list(`${STATE}/parts`)).length).toBe(1)
    expect(held.launchd.booted).toBe(1)
  })

  test("launchd not letting go: nothing was moved, and the words say so", async () => {
    const held = await benched({ holdsAfterBootout: true })
    const before = await tree(held.bench.files, "/")
    expect(await rolled(held, ["--yes"])).toBe(1)
    expect(held.err).toEqual(["launchd did not let dev.tend.daemon go: it is still running as pid 4242, so nothing was moved. Run bun run rollback:gardens --yes again."])
    expect(steps(held).filter((step) => step.startsWith("move "))).toEqual([])
    expect(await tree(held.bench.files, "/")).toEqual(before)
  })

  test("a failed step after the apps traded places puts the newer app back, and the words say only what was done", async () => {
    const held = await benched()
    held.failRename(`${STATE}/state.json`)
    const before = await docOf(held.bench.files, STATE)
    expect(await rolled(held, ["--yes"])).toBe(1)
    expect(held.out.slice(PLAN.length)).toEqual([
      "Stopping the daemon's launch agent dev.tend.daemon.",
      `Returned Tend Gardens ${A} to ${APP}; Tend Gardens ${B} is at ${ROLLED_BACK}.`,
      `Moved state.json.1 aside as ${ASIDE}/state.json.1.`,
      `Moved state.json.2 aside as ${ASIDE}/state.json.2.`,
      `Moved state.json.3 aside as ${ASIDE}/state.json.3.`,
      `Put Tend Gardens ${B} back at ${APP}.`,
    ])
    expect(held.err).toEqual([
      `bun run rollback:gardens stopped part way: ${STATE}/state.json: the disk refused this move. Only the steps printed above were done; Tend Gardens starts again as it stands.`,
    ])
    const files = held.bench.files
    expect(text(await files.read(`${APP}/Contents/Info.plist`))).toContain(`<string>${B}</string>`)
    expect(text(await files.read(`${PREVIOUS}/Contents/Info.plist`))).toContain(`<string>${A}</string>`)
    expect(await docOf(files, STATE)).toEqual(before)
    expect(await docOf(files, SLOT)).toEqual({ "notes/a": "by A" })
    expect(steps(held).slice(-2)).toEqual([`launchctl bootstrap gui/${UID} ${AGENT.plist}`, `open ${APP}`])
  })

  test("launchd not taking the agent back says how to start it, and the app still opens", async () => {
    const held = await benched({ refusesBootstrap: true })
    expect(await rolled(held, ["--yes"])).toBe(0)
    expect(held.err).toEqual([`launchd did not take ${AGENT.plist} back: Bootstrap failed: 5: Input/output error. Start it with launchctl bootstrap gui/${UID} ${AGENT.plist}.`])
    expect(steps(held).at(-1)).toBe(`open ${APP}`)
  })

  test("a second rollback finds a kept app or document taken and picks the next free names", async () => {
    const held = await benched()
    await held.bench.files.writePrivate(`${ASIDE}/state.json`, encoded("an earlier rollback's"))
    await appAt(held.bench, ROLLED_BACK, B)
    expect(await rolled(held, ["--yes"])).toBe(0)
    expect(held.out.at(-1)).toBe(`Restored the state document Tend Gardens ${A} kept; the one Tend Gardens ${B} wrote is beside it in ${ASIDE}.~2~.`)
    expect(held.out).toContain(`Returned Tend Gardens ${A} to ${APP}; Tend Gardens ${B} is at ${DATA}/installs/rolled-back/Tend Gardens-${B}.app.~2~.`)
    expect(text(await held.bench.files.read(`${ASIDE}/state.json`))).toBe("an earlier rollback's")
  })
})

describe("what bun run rollback:gardens refuses, each in its words", () => {
  const refused = async (held: Bench, args: readonly string[] = ["--yes"]): Promise<readonly string[]> => {
    const before = await tree(held.bench.files, "/")
    const code = await rolled(held, args)
    expect(await tree(held.bench.files, "/")).toEqual(before)
    expect(held.ran).toEqual([])
    expect(held.out).toEqual([])
    return [String(code), ...held.err]
  }

  test("an argument other than --yes", async () => {
    expect(await refused(await benched(), ["--force"])).toEqual(["2", "bun run rollback:gardens takes only --yes, not --force."])
  })

  test("a machine that is not a Mac", async () => {
    const held = await benched()
    const code = await rolled(held, [], { ...ASKED, machine: { ...ASKED.machine, platform: "linux" } })
    expect([code, ...held.err]).toEqual([2, "bun run rollback:gardens runs on the Mac where Tend Gardens is installed, and this machine is linux on arm64."])
  })

  test("nothing kept", async () => {
    const held = await benched()
    await held.bench.files.remove(SLOT)
    expect(await refused(held)).toEqual(["1", `${STATE} keeps no state document from an earlier build; there is nothing to roll back to.`])
  })

  test("more than one kept", async () => {
    const held = await benched()
    const other = beforeSlotOf(STATE, BuildId.spelled("0.1.3+0000000"))
    await held.bench.files.writePrivate(`${other}/state.json`, encoded("{}"))
    expect(await refused(held)).toEqual(["1", `${STATE} keeps more than one earlier state document (before-0.1.3+0000000, before-${A}); keep the one to return to.`])
  })

  test("a current document that names no build", async () => {
    const held = await benched()
    const index = JSON.parse(text(await held.bench.files.read(`${STATE}/state.json`))) as Record<string, unknown>
    await held.bench.files.writePrivate(`${STATE}/state.json`, encoded(JSON.stringify({ ...index, build: null })))
    expect(await refused(held)).toEqual(["1", `The state document at ${STATE}/state.json names no build that wrote it.`])
  })

  test("no current document", async () => {
    const held = await benched()
    await held.bench.files.remove(`${STATE}/state.json`)
    expect(await refused(held)).toEqual(["1", `There is no state document at ${STATE}/state.json.`])
  })

  test("a current document that does not read", async () => {
    const held = await benched()
    await held.bench.files.writePrivate(`${STATE}/state.json`, encoded("not json"))
    expect(await refused(held)).toEqual(["1", `The state document at ${STATE}/state.json does not read as a state document.`])
  })

  test("a current document not newer than the kept one", async () => {
    const held = await benched()
    const index = JSON.parse(text(await held.bench.files.read(`${STATE}/state.json`))) as Record<string, unknown>
    await held.bench.files.writePrivate(`${STATE}/state.json`, encoded(JSON.stringify({ ...index, build: A })))
    expect(await refused(held)).toEqual(["1", `The state document was written by Tend Gardens ${A}, which is not newer than ${A}; there is nothing to roll back.`])
  })

  test("a kept document of another build than its slot names", async () => {
    const held = await benched()
    const index = JSON.parse(text(await held.bench.files.read(`${SLOT}/state.json`))) as Record<string, unknown>
    await held.bench.files.writePrivate(`${SLOT}/state.json`, encoded(JSON.stringify({ ...index, build: "0.1.3+0000000" })))
    expect(await refused(held)).toEqual(["1", `${SLOT}/state.json was written by Tend Gardens 0.1.3+0000000, not ${A}.`])
  })

  test("no kept app", async () => {
    const held = await benched()
    await held.bench.files.remove(PREVIOUS)
    expect(await refused(held)).toEqual(["1", `There is no previous Tend Gardens at ${PREVIOUS}.`])
  })

  test("a kept app of another build than the kept document", async () => {
    const held = await benched()
    await appAt(held.bench, PREVIOUS, "0.1.3+0000000")
    expect(await refused(held)).toEqual(["1", `${PREVIOUS} is Tend Gardens 0.1.3+0000000, not ${A}, which kept the state document.`])
  })

  test("a kept app that names no build", async () => {
    const held = await benched()
    await held.bench.files.writeAtomic(`${PREVIOUS}/Contents/Info.plist`, encoded("<plist></plist>"))
    expect(await refused(held)).toEqual(["1", `${PREVIOUS} is Tend Gardens of no stated build, not ${A}, which kept the state document.`])
  })
})

