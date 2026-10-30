import { afterEach, expect, test } from "bun:test"
import { cpSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { carriedSubtreeDigest, carryListsPath, collectCarriedTree, parseCarryManifest, sha256Hex, nodeCarriedFiles } from "../../../apps/daemon/src/stations/carried-tree"
import { stationIoFixture } from "./testing/station-io"
import { pantrySettingsOf } from "./stations/pantry/settings"
import { createPantryStation } from "./stations/pantry/station"
import { carriedDigest } from "./stations/workers/replacement/carried-replacement"

const RUNS_THE_CARRY_SCRIPTS_MS = 30_000

const temps: string[] = []
afterEach(() => { for (const path of temps.splice(0)) rmSync(path, { recursive: true, force: true }) })
const temp = (): string => { const path = realpathSync(mkdtempSync(join(tmpdir(), "tend-carry-declaration-"))); temps.push(path); return path }

const io = { now: () => 0, newId: () => "a", environment: { XDG_STATE_HOME: "/nonexistent/tend-test-state" }, commands: stationIoFixture().io.commands, wait: stationIoFixture().io.wait }
const manifestText = readFileSync(join(import.meta.dir, ".tend-carry"), "utf8")

test("Pantry declares the setup carry from its settings: the setup root to the setup slot, conflicts asked of the station its settings name", () => {
  const station = createPantryStation(pantrySettingsOf({ machine: "dev-example", setupRoot: "/Users/someone/setup", carryRequestsTo: "workers" }), io)
  expect(station.machine).toMatchObject({ transport: "ssh", host: "dev-example" })
  expect(station.carries).toEqual([{ from: "/Users/someone/setup", slot: "setup", requestsTo: "workers" }])
  expect(createPantryStation(pantrySettingsOf({ machine: "dev-example", setupRoot: "../..", carryRequestsTo: "helpers" }), io).carries)
    .toEqual([{ from: "../..", slot: "setup", requestsTo: "helpers" }])
})

test("a Pantry without a setup root is refused as a setting to enter, not a crash", () => {
  expect(() => pantrySettingsOf({ machine: "dev-example", carryRequestsTo: "workers" })).toThrow('The setting "setupRoot" of "pantry" is not set — enter it in Settings › Stations or in pantry/settings.json.')
  expect(() => pantrySettingsOf({ machine: "dev-example", setupRoot: "/Users/someone/setup" })).toThrow('The setting "carryRequestsTo" of "pantry" is not set')
  expect(() => createPantryStation(pantrySettingsOf({ machine: "dev-example", setupRoot: "/s", carryRequestsTo: "not a station" }), io)).toThrow("A carry's requestsTo is the id of the station")
})

test("the setup's .tend-carry lists the config that travels, never node_modules, caches or the stations themselves, and fits a carried tree's bounds", async () => {
  const manifest = parseCarryManifest(manifestText)
  const setup = temp()
  cpSync(import.meta.dir, join(setup, "tend"), { recursive: true, filter: (source) => !source.split("/").includes("node_modules") && source !== join(import.meta.dir, "stations") })
  mkdirSync(join(setup, "tend", "contexts", "workers"), { recursive: true })
  writeFileSync(join(setup, "tend", "contexts", "workers", "tend.station.ts"), "export default {}\n")
  for (const [path, text] of Object.entries({
    "pi/agent/AGENTS.md": "agents", "pi/agent/extensions/bun.lock": "{}", "pi/agent/extensions/node_modules/left-pad/index.js": "x", "pi/lessons.md": "lessons",
    "claude-code/CLAUDE.md": "claude", "claude-code/.claude/skills/own/SKILL.md": "skill", "claude-code/.claude/agents/reviewer.md": "agent",
    "claude-code/.claude/projects/session.jsonl": "runtime", "claude-code/.claude/history.jsonl": "runtime", "claude-code/.claude/settings.local.json": "{}",
    "claude-code/secrets/token": "secret", "claude-code/.mcp.json": "{}", "scripts/bootstrap-machine.sh": "#!/bin/sh", "tools/ts-refactor/cli.ts": "x",
    "secrets/token": "secret", "codex/skills/frontend-design/scripts/run.sh": "x", "tend/.cache/build.js": "x",
  })) { mkdirSync(join(setup, path, ".."), { recursive: true }); writeFileSync(join(setup, path), text) }
  const tree = await collectCarriedTree({ from: setup, manifest, previous: null, files: nodeCarriedFiles, hash: sha256Hex })
  const paths = new Set(tree.files.map(file => file.path))
  for (const carried of ["pi/agent/AGENTS.md", "pi/agent/extensions/bun.lock", "pi/lessons.md", "claude-code/CLAUDE.md", "claude-code/.claude/skills/own/SKILL.md", "claude-code/.claude/agents/reviewer.md", "scripts/bootstrap-machine.sh", "tools/ts-refactor/cli.ts", "tend/scripts/link-carried-setup.sh"]) {
    expect(paths.has(carried)).toBe(true)
  }
  for (const left of ["pi/agent/extensions/node_modules/left-pad/index.js", "claude-code/.claude/projects/session.jsonl", "claude-code/.claude/history.jsonl", "claude-code/.claude/settings.local.json", "claude-code/secrets/token", "claude-code/.mcp.json", "secrets/token", "codex/skills/frontend-design/scripts/run.sh", "tend/.cache/build.js", "tend/contexts/workers/tend.station.ts"]) {
    expect(paths.has(left)).toBe(false)
  }
  for (const file of tree.files) expect([file.path, carryListsPath(manifest, file.path.split("/").slice(0, -1).join("/"), true)]).toEqual([file.path, true])
  expect(tree.files.length).toBeLessThanOrEqual(4_096)
  expect(tree.files.reduce((bytes, file) => bytes + file.size, 0)).toBeLessThanOrEqual(64 * 1024 * 1024)
  expect(tree.run).toEqual(["sh tend/scripts/link-carried-setup.sh", "sh tend/scripts/install-carried-dependencies.sh"])
})

test("Workers digests a carried subtree exactly as the owner's preflight does", () => {
  const files = [{ path: "lessons.md", sha256: "b".repeat(64), executable: false, link: null }, { path: "bin/pi", sha256: "a".repeat(64), executable: true, link: null }]
  expect(carriedDigest(files)).toBe(carriedSubtreeDigest(files))
})

const runLine = (command: string, environment: Record<string, string>, cwd: string) =>
  Bun.spawnSync(["/bin/sh", "-c", command], { cwd, env: { PATH: "/usr/bin:/bin", ...environment }, stdout: "pipe", stderr: "pipe" })

test("the run: step links the machine's Pi and Claude Code config to the slot, entry by entry, and publishes the slot where Workers finds it", () => {
  const root = temp()
  const slot = join(root, "tend-state", "carried", "pantry", "setup")
  const home = join(root, "home")
  mkdirSync(join(slot, "tend", "scripts"), { recursive: true })
  cpSync(join(import.meta.dir, "scripts", "link-carried-setup.sh"), join(slot, "tend", "scripts", "link-carried-setup.sh"))
  for (const path of ["pi/agent/AGENTS.md", "pi/agent/settings.json", "pi/lessons.md", "pi/agent/skills/review-pr/SKILL.md", "pi/agent/skills/own/SKILL.md", "pi/agent/skills/shared/SKILL.md", "pi/agent/extensions/index.ts", "pi/tools/ff",
    "tools/video-demo/video-demo.mjs", "pi/agent/skills/drafts/notes.md", "claude-code/CLAUDE.md", "claude-code/.claude/skills/own/SKILL.md", "claude-code/.claude/agents/reviewer.md"]) {
    mkdirSync(join(slot, path, ".."), { recursive: true }); writeFileSync(join(slot, path), path)
  }
  symlinkSync("../../../pi/agent/skills/shared", join(slot, "claude-code", ".claude", "skills", "shared"))
  mkdirSync(join(home, ".pi", "agent", "sessions"), { recursive: true })
  writeFileSync(join(home, ".pi", "agent", "auth.json"), "{}")
  mkdirSync(join(home, ".claude", "projects"), { recursive: true })
  mkdirSync(join(home, ".local", "bin"), { recursive: true })
  symlinkSync(join(root, "ai-sharing", "brian-setup", "tools", "video-demo-scaffold", "video-demo-scaffold.mjs"), join(home, ".local", "bin", "video-demo-scaffold"))
  const environment = { HOME: home, TEND_CARRY_SLOT: slot }

  const first = runLine("sh tend/scripts/link-carried-setup.sh", environment, slot)
  expect(first.stderr.toString()).toBe("")
  expect(first.exitCode).toBe(0)
  expect(readlinkSync(join(home, ".pi", "agent", "AGENTS.md"))).toBe(join(slot, "pi", "agent", "AGENTS.md"))
  expect(readlinkSync(join(home, ".pi", "agent", "skills"))).toBe(join(slot, "pi", "agent", "skills"))
  expect(readlinkSync(join(home, ".pi", "agent", "extensions"))).toBe(join(slot, "pi", "agent", "extensions"))
  expect(readlinkSync(join(home, ".pi", "tools"))).toBe(join(slot, "pi", "tools"))
  expect(readlinkSync(join(home, ".pi", "lessons.md"))).toBe(join(slot, "pi", "lessons.md"))
  expect(lstatSync(join(home, ".pi", "agent", "sessions")).isDirectory()).toBe(true)
  expect(readFileSync(join(home, ".pi", "agent", "auth.json"), "utf8")).toBe("{}")
  expect(readlinkSync(join(home, ".claude", "CLAUDE.md"))).toBe(join(slot, "claude-code", "CLAUDE.md"))
  expect(readlinkSync(join(home, ".claude", "skills", "own"))).toBe(join(slot, "claude-code", ".claude", "skills", "own"))
  expect(readlinkSync(join(home, ".claude", "skills", "review-pr"))).toBe(join(slot, "pi", "agent", "skills", "review-pr"))
  expect(readlinkSync(join(home, ".claude", "skills", "shared"))).toBe(join(slot, "claude-code", ".claude", "skills", "shared"))
  expect(readFileSync(join(home, ".claude", "skills", "shared", "SKILL.md"), "utf8")).toBe("pi/agent/skills/shared/SKILL.md")
  expect(readlinkSync(join(home, ".claude", "agents", "reviewer.md"))).toBe(join(slot, "claude-code", ".claude", "agents", "reviewer.md"))
  expect(lstatSync(join(home, ".claude", "projects")).isDirectory()).toBe(true)
  expect(readlinkSync(join(home, ".local", "state", "tend", "carried", "pantry", "setup"))).toBe(slot)
  expect(readlinkSync(join(home, ".local", "bin", "video-demo"))).toBe(join(slot, "tools", "video-demo", "video-demo.mjs"))
  expect(lstatSync(join(home, ".local", "bin", "video-demo-scaffold"), { throwIfNoEntry: false })).toBeUndefined()
  expect(lstatSync(join(home, ".claude", "skills", "drafts"), { throwIfNoEntry: false })).toBeUndefined()

  expect(runLine("sh tend/scripts/link-carried-setup.sh", environment, slot).exitCode).toBe(0)
  expect(readlinkSync(join(home, ".pi", "agent", "skills"))).toBe(join(slot, "pi", "agent", "skills"))

  rmSync(join(slot, "claude-code", ".claude", "agents", "reviewer.md"))
  symlinkSync(join(root, "elsewhere", "kept.md"), join(home, ".claude", "agents", "kept.md"))
  expect(runLine("sh tend/scripts/link-carried-setup.sh", environment, slot).exitCode).toBe(0)
  expect(lstatSync(join(home, ".claude", "agents", "reviewer.md"), { throwIfNoEntry: false })).toBeUndefined()
  expect(readlinkSync(join(home, ".claude", "agents", "kept.md"))).toBe(join(root, "elsewhere", "kept.md"))

  rmSync(join(home, ".pi", "agent", "skills"))
  mkdirSync(join(home, ".pi", "agent", "skills", "mine"), { recursive: true })
  expect(runLine("sh tend/scripts/link-carried-setup.sh", environment, slot).exitCode).toBe(0)
  expect(readlinkSync(join(home, ".pi", "agent", "skills"))).toBe(join(slot, "pi", "agent", "skills"))
  expect(lstatSync(join(home, ".local", "state", "tend", "pre-carry", ".pi", "agent", "skills", "mine")).isDirectory()).toBe(true)
  expect(readlinkSync(join(home, ".claude", "CLAUDE.md"))).toBe(join(slot, "claude-code", "CLAUDE.md"))
}, RUNS_THE_CARRY_SCRIPTS_MS)

test("the run: step moves a real file the machine holds aside before it links, keeping it under pre-carry, adds the lessons only the machine held to the carried lessons so they travel back, and never fails for it", () => {
  const root = temp()
  const slot = join(root, "tend-state", "carried", "pantry", "setup")
  const home = join(root, "home")
  const kept = join(home, ".local", "state", "tend", "pre-carry")
  mkdirSync(join(slot, "tend", "scripts"), { recursive: true })
  cpSync(join(import.meta.dir, "scripts", "link-carried-setup.sh"), join(slot, "tend", "scripts", "link-carried-setup.sh"))
  for (const path of ["pi/agent/settings.json", "pi/agent/AGENTS.md", "pi/lessons.md"]) { mkdirSync(join(slot, path, ".."), { recursive: true }); writeFileSync(join(slot, path), "from the Mac") }
  mkdirSync(join(home, ".pi", "agent"), { recursive: true })
  writeFileSync(join(home, ".pi", "agent", "settings.json"), "REAL-DEVBOX")
  writeFileSync(join(home, ".pi", "lessons.md"), "from the Mac\nlessons only the devbox holds\n")
  mkdirSync(join(kept, ".pi"), { recursive: true })
  writeFileSync(join(kept, ".pi", "lessons.md"), "an earlier move")
  const environment = { HOME: home, TEND_CARRY_SLOT: slot }

  const run = runLine("sh tend/scripts/link-carried-setup.sh", environment, slot)
  expect(run.exitCode).toBe(0)
  expect(readlinkSync(join(home, ".pi", "agent", "settings.json"))).toBe(join(slot, "pi", "agent", "settings.json"))
  expect(readlinkSync(join(home, ".pi", "lessons.md"))).toBe(join(slot, "pi", "lessons.md"))
  expect(readFileSync(join(kept, ".pi", "agent", "settings.json"), "utf8")).toBe("REAL-DEVBOX")
  expect(readFileSync(join(kept, ".pi", "lessons.md"), "utf8")).toBe("an earlier move")
  expect(readFileSync(join(kept, ".pi", "lessons.md.2"), "utf8")).toBe("from the Mac\nlessons only the devbox holds\n")
  expect(readFileSync(join(slot, "pi", "lessons.md"), "utf8")).toBe("from the Mac\nlessons only the devbox holds\n")
  expect(readlinkSync(join(home, ".pi", "agent", "AGENTS.md"))).toBe(join(slot, "pi", "agent", "AGENTS.md"))

  expect(runLine("sh tend/scripts/link-carried-setup.sh", environment, slot).exitCode).toBe(0)
  expect(lstatSync(join(kept, ".pi", "lessons.md.3"), { throwIfNoEntry: false })).toBeUndefined()
  expect(readFileSync(join(slot, "pi", "lessons.md"), "utf8")).toBe("from the Mac\nlessons only the devbox holds\n")
}, RUNS_THE_CARRY_SCRIPTS_MS)

test("a machine bootstrapped with real Claude agents and a real lessons file still gets the carried extensions installed after every run: line", () => {
  const root = temp()
  const slot = join(root, "tend-state", "carried", "pantry", "setup")
  const home = join(root, "home")
  const bin = join(root, "bin")
  mkdirSync(join(slot, "tend", "scripts"), { recursive: true })
  for (const script of ["link-carried-setup.sh", "install-carried-dependencies.sh"]) cpSync(join(import.meta.dir, "scripts", script), join(slot, "tend", "scripts", script))
  for (const path of ["pi/lessons.md", "pi/agent/extensions/bun.lock", "claude-code/.claude/agents/reviewer.md"]) { mkdirSync(join(slot, path, ".."), { recursive: true }); writeFileSync(join(slot, path), "from the Mac") }
  mkdirSync(join(home, ".claude", "agents"), { recursive: true })
  writeFileSync(join(home, ".claude", "agents", "reviewer.md"), "generated by bootstrap")
  mkdirSync(join(home, ".pi"), { recursive: true })
  writeFileSync(join(home, ".pi", "lessons.md"), "lessons only the devbox holds")
  mkdirSync(bin)
  writeFileSync(join(bin, "bun"), `#!/bin/sh\necho "$PWD $*" >> ${JSON.stringify(join(root, "installs"))}\nmkdir -p node_modules\n`, { mode: 0o755 })
  const environment = { HOME: home, TEND_CARRY_SLOT: slot, PATH: `${bin}:/usr/bin:/bin` }

  const failures = parseCarryManifest(manifestText).run.flatMap(command => { const { exitCode } = runLine(command, environment, slot); return exitCode === 0 ? [] : [`${command} (exit ${exitCode})`] })
  expect(failures).toEqual([])
  expect(readFileSync(join(root, "installs"), "utf8").trim()).toBe(`${join(slot, "pi", "agent", "extensions")} install --frozen-lockfile`)
  expect(readlinkSync(join(home, ".claude", "agents", "reviewer.md"))).toBe(join(slot, "claude-code", ".claude", "agents", "reviewer.md"))
  expect(readFileSync(join(home, ".local", "state", "tend", "pre-carry", ".claude", "agents", "reviewer.md"), "utf8")).toBe("generated by bootstrap")
  expect(readFileSync(join(home, ".local", "state", "tend", "pre-carry", ".pi", "lessons.md"), "utf8")).toBe("lessons only the devbox holds")
}, RUNS_THE_CARRY_SCRIPTS_MS)

test("the run: step installs a carried lockfile's dependencies only when the lockfile changed since the last install", () => {
  const root = temp()
  const slot = join(root, "slot")
  const bin = join(root, "bin")
  mkdirSync(join(slot, "tend", "scripts"), { recursive: true })
  cpSync(join(import.meta.dir, "scripts", "install-carried-dependencies.sh"), join(slot, "tend", "scripts", "install-carried-dependencies.sh"))
  mkdirSync(join(slot, "pi", "agent", "extensions"), { recursive: true })
  mkdirSync(join(slot, "pi", "tools"), { recursive: true })
  writeFileSync(join(slot, "pi", "agent", "extensions", "bun.lock"), "one")
  mkdirSync(bin)
  writeFileSync(join(bin, "bun"), `#!/bin/sh\necho "$PWD $*" >> ${JSON.stringify(join(root, "installs"))}\nmkdir -p node_modules\n`, { mode: 0o755 })
  const environment = { HOME: root, TEND_CARRY_SLOT: slot, PATH: `${bin}:/usr/bin:/bin` }
  const installs = () => readFileSync(join(root, "installs"), "utf8").trim().split("\n")

  expect(runLine("sh tend/scripts/install-carried-dependencies.sh", environment, slot).exitCode).toBe(0)
  expect(installs()).toEqual([`${join(slot, "pi", "agent", "extensions")} install --frozen-lockfile`])
  expect(runLine("sh tend/scripts/install-carried-dependencies.sh", environment, slot).exitCode).toBe(0)
  expect(installs()).toHaveLength(1)
  writeFileSync(join(slot, "pi", "agent", "extensions", "bun.lock"), "two")
  expect(runLine("sh tend/scripts/install-carried-dependencies.sh", environment, slot).exitCode).toBe(0)
  expect(installs()).toHaveLength(2)
}, RUNS_THE_CARRY_SCRIPTS_MS)
