import { afterEach, expect, test } from "bun:test"
import { cpSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { carryListsPath, collectCarriedTree, parseCarryManifest, sha256Hex } from "../../../apps/daemon/src/stations/station-discovery"
import { carriedSubtreeDigest } from "../../../apps/daemon/src/stations/station-source-snapshot"
import { stationIoFixture } from "./testing/station-io"
import { pantrySettingsOf } from "./stations/pantry/settings"
import { createPantryStation } from "./stations/pantry/station"
import { carriedDigest } from "./stations/workers/replacement/carried-replacement"

const temps: string[] = []
afterEach(() => { for (const path of temps.splice(0)) rmSync(path, { recursive: true, force: true }) })
const temp = (): string => { const path = realpathSync(mkdtempSync(join(tmpdir(), "tend-carry-declaration-"))); temps.push(path); return path }

const io = { now: () => 0, newId: () => "a", environment: { XDG_STATE_HOME: "/nonexistent/tend-test-state" }, commands: stationIoFixture().io.commands }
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
  const tree = await collectCarriedTree({ from: setup, manifest, previous: null, hash: sha256Hex })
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
  const files = [{ path: "lessons.md", sha256: "b".repeat(64), executable: false }, { path: "bin/pi", sha256: "a".repeat(64), executable: true }]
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
  for (const path of ["pi/agent/AGENTS.md", "pi/agent/settings.json", "pi/lessons.md", "pi/agent/skills/review-pr/SKILL.md", "pi/agent/skills/own/SKILL.md", "pi/agent/extensions/index.ts", "pi/tools/ff",
    "claude-code/CLAUDE.md", "claude-code/.claude/skills/own/SKILL.md", "claude-code/.claude/agents/reviewer.md"]) {
    mkdirSync(join(slot, path, ".."), { recursive: true }); writeFileSync(join(slot, path), path)
  }
  mkdirSync(join(home, ".pi", "agent", "sessions"), { recursive: true })
  writeFileSync(join(home, ".pi", "agent", "auth.json"), "{}")
  mkdirSync(join(home, ".claude", "projects"), { recursive: true })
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
  expect(readlinkSync(join(home, ".claude", "agents", "reviewer.md"))).toBe(join(slot, "claude-code", ".claude", "agents", "reviewer.md"))
  expect(lstatSync(join(home, ".claude", "projects")).isDirectory()).toBe(true)
  expect(readlinkSync(join(home, ".local", "state", "tend", "carried", "pantry", "setup"))).toBe(slot)

  expect(runLine("sh tend/scripts/link-carried-setup.sh", environment, slot).exitCode).toBe(0)
  expect(readlinkSync(join(home, ".pi", "agent", "skills"))).toBe(join(slot, "pi", "agent", "skills"))

  rmSync(join(slot, "claude-code", ".claude", "agents", "reviewer.md"))
  symlinkSync(join(root, "elsewhere", "kept.md"), join(home, ".claude", "agents", "kept.md"))
  expect(runLine("sh tend/scripts/link-carried-setup.sh", environment, slot).exitCode).toBe(0)
  expect(lstatSync(join(home, ".claude", "agents", "reviewer.md"), { throwIfNoEntry: false })).toBeUndefined()
  expect(readlinkSync(join(home, ".claude", "agents", "kept.md"))).toBe(join(root, "elsewhere", "kept.md"))

  rmSync(join(home, ".pi", "agent", "skills"))
  mkdirSync(join(home, ".pi", "agent", "skills", "mine"), { recursive: true })
  const blocked = runLine("sh tend/scripts/link-carried-setup.sh", environment, slot)
  expect(blocked.exitCode).toBe(1)
  expect(blocked.stderr.toString()).toContain(`${join(home, ".pi", "agent", "skills")} is a real directory; move it aside to link it to ${join(slot, "pi", "agent", "skills")}`)
  expect(readlinkSync(join(home, ".claude", "CLAUDE.md"))).toBe(join(slot, "claude-code", "CLAUDE.md"))
})

test("the run: step never replaces a real file the machine holds: it names the file, keeps it, and fails the step", () => {
  const root = temp()
  const slot = join(root, "tend-state", "carried", "pantry", "setup")
  const home = join(root, "home")
  mkdirSync(join(slot, "tend", "scripts"), { recursive: true })
  cpSync(join(import.meta.dir, "scripts", "link-carried-setup.sh"), join(slot, "tend", "scripts", "link-carried-setup.sh"))
  for (const path of ["pi/agent/settings.json", "pi/agent/AGENTS.md", "pi/lessons.md"]) { mkdirSync(join(slot, path, ".."), { recursive: true }); writeFileSync(join(slot, path), "from the Mac") }
  mkdirSync(join(home, ".pi", "agent"), { recursive: true })
  writeFileSync(join(home, ".pi", "agent", "settings.json"), "REAL-DEVBOX")
  writeFileSync(join(home, ".pi", "lessons.md"), "lessons only the devbox holds")

  const run = runLine("sh tend/scripts/link-carried-setup.sh", { HOME: home, TEND_CARRY_SLOT: slot }, slot)
  expect(run.exitCode).toBe(1)
  expect(run.stderr.toString()).toContain(`${join(home, ".pi", "agent", "settings.json")} is a real file; move it aside to link it to ${join(slot, "pi", "agent", "settings.json")}`)
  expect(run.stderr.toString()).toContain(`${join(home, ".pi", "lessons.md")} is a real file; move it aside to link it to ${join(slot, "pi", "lessons.md")}`)
  expect(lstatSync(join(home, ".pi", "agent", "settings.json")).isSymbolicLink()).toBe(false)
  expect(readFileSync(join(home, ".pi", "agent", "settings.json"), "utf8")).toBe("REAL-DEVBOX")
  expect(readFileSync(join(home, ".pi", "lessons.md"), "utf8")).toBe("lessons only the devbox holds")
  expect(readlinkSync(join(home, ".pi", "agent", "AGENTS.md"))).toBe(join(slot, "pi", "agent", "AGENTS.md"))
})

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
})
