import { afterEach, expect, test } from "bun:test"
import { rmSync } from "node:fs"
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"

import { checkBoundaries, type BoundaryFilesystem } from "./check-boundaries"

const checker = join(import.meta.dir, "check-boundaries.ts")
const repository = resolve(import.meta.dir, "..")
const roots: string[] = []
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }) })

const tree = async (files: Record<string, string>) => {
  const root = await mkdtemp(join(tmpdir(), "tend-boundaries-"))
  roots.push(root)
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true })
    await writeFile(join(root, path), text)
  }
  return root
}
const cli = async (root: string) => {
  const child = Bun.spawn([process.execPath, checker, root], { stdout: "pipe", stderr: "pipe", env: { ...process.env, FORCE_COLOR: "0", NO_COLOR: "1" } })
  const [stdout, stderr, exit] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
  return { exit, stdout: stdout.trim(), violations: stderr.trim().split("\n").filter(Boolean).sort() }
}
const check = async (root: string, files?: BoundaryFilesystem) => {
  const result = await checkBoundaries(root, files)
  return { ...result, violations: [...result.violations].sort() }
}

const daemonOwner = `import { Effect, Scope } from "effect"\nexport const owner = Effect.scoped(Scope.make())\n`
const plainKit = `export const token = "--tend-space-1"\n`

test("a shared package that imports effect as a value fails the check", async () => {
  const root = await tree({
    "apps/daemon/src/runtime/owner.ts": daemonOwner,
    "packages/kit/src/token.ts": plainKit,
    "packages/tend/src/retry.ts": `import { Schedule } from "effect"\nexport const retry = Schedule.spaced("1 second")\n`,
  })
  const result = await cli(root)
  expect(result.exit).toBe(1)
  expect(result.violations).toEqual(["packages/tend/src/retry.ts: code outside the daemon runtime imports effect"])
  expect(result.stdout).toBe("")
})

test("a type-only effect import outside the daemon is still a violation", async () => {
  const root = await tree({
    "apps/daemon/src/runtime/owner.ts": daemonOwner,
    "packages/protocol/src/scope.ts": `import type { Scope } from "effect"\nexport type Owned = { scope: Scope.Scope }\n`,
    "packages/boards/src/shape.ts": `export type Shape = { id: string; kind: import("effect/Schedule").Schedule<unknown> }\n`,
  })
  const result = await check(root)
  expect(result.missing).toBeUndefined()
  expect(result.violations).toEqual([
    "packages/boards/src/shape.ts: code outside the daemon runtime imports effect/Schedule",
    "packages/protocol/src/scope.ts: code outside the daemon runtime imports effect",
  ])
})

test("an authored example station and tooling are walked for the effect rule only", async () => {
  const root = await tree({
    "apps/daemon/src/runtime/owner.ts": daemonOwner,
    "packages/kit/src/token.ts": plainKit,
    "examples/stations/delivery/station.tsx": `import { Effect } from "effect"\nexport const station = () => Effect.void\n`,
    "tooling/build/sidecar.ts": `import { invoke } from "@tauri-apps/api/core"\nimport { Effect } from "effect/Effect"\nexport const build = () => invoke("build", Effect.void)\n`,
    "tooling/visual/shot.ts": `import { token } from "../../packages/kit/src/token"\nexport const shot = token\n`,
  })
  const result = await check(root)
  expect(result.missing).toBeUndefined()
  expect(result.violations).toEqual([
    "examples/stations/delivery/station.tsx: code outside the daemon runtime imports effect",
    "tooling/build/sidecar.ts: code outside the daemon runtime imports effect/Effect",
  ])
})

test("a clean tree passes, counting every walked module, and daemon owners may use effect", async () => {
  const root = await tree({
    "apps/daemon/src/runtime/owner.ts": daemonOwner,
    "apps/daemon/src/runtime/scope.ts": `import type { Scope } from "effect"\nexport type Owned = Scope.Scope\n`,
    "packages/kit/src/token.ts": plainKit,
    "examples/stations/delivery/station.tsx": `export const station = () => "plain async authoring"\n`,
    "tooling/visual/shot.ts": `export const shot = 1\n`,
    "tooling/visual/shot.test.ts": `import { Effect } from "effect"\n`,
  })
  const result = await check(root)
  expect(result).toEqual({ violations: [], modules: 5 })
})

test("an agent program's word in the daemon's conversation code, the state document or the protocol is a violation; in its adapter it is not", async () => {
  const root = await tree({
    "apps/daemon/src/runtime/owner.ts": daemonOwner,
    "apps/daemon/src/conversations/wire.ts": `export const queued = (mode: string) => mode === "followUp"\n`,
    "apps/daemon/src/conversations/delivery.ts": `export const steers = (delivery: string) => delivery === "steer"\n`,
    "apps/daemon/src/state/document.ts": `export const settled = "agent_settled"\n`,
    "packages/protocol/src/client.ts": `export type Mode = "follow_up"\n`,
    "packages/tend/src/pi-transport.ts": `export const modes = ["followUp", "follow_up"]\n`,
    "apps/daemon/src/sessions/host.ts": `export const elsewhere = "followUp"\n`,
  })
  const result = await check(root)
  expect(result.violations).toHaveLength(3)
  expect(result.violations).toEqual([
    "apps/daemon/src/conversations/wire.ts: names an agent program's vocabulary (followUp); a program's words belong in its transport adapter",
    "apps/daemon/src/state/document.ts: names an agent program's vocabulary (agent_settled); a program's words belong in its transport adapter",
    "packages/protocol/src/client.ts: names an agent program's vocabulary (follow_up); a program's words belong in its transport adapter",
  ])
})

test("a gate file is a test, not shared source: a kit gate may reach a daemon module the way a kit test may", async () => {
  const root = await tree({
    "apps/daemon/src/runtime/owner.ts": daemonOwner,
    "apps/daemon/src/stations/styles.ts": `export const candidates = () => []\n`,
    "packages/kit/src/token.ts": plainKit,
    "packages/kit/src/token.gate.ts": `import { candidates } from "../../../apps/daemon/src/stations/styles"\nexport const gate = candidates()\n`,
    "packages/kit/src/token.test.ts": `import { candidates } from "../../../apps/daemon/src/stations/styles"\nexport const suite = candidates()\n`,
  })
  const result = await cli(root)
  expect(result.exit).toBe(0)
  expect(result.violations).toEqual([])
  expect(result.stdout).toBe("Architecture boundaries checked across 3 source modules.")
})

test("the rebuild itself keeps effect inside its daemon", async () => {
  const result = await cli(join(repository, "next"))
  expect(result.violations).toEqual([])
  expect(result.exit).toBe(0)
  expect(result.stdout).toMatch(/^Architecture boundaries checked across \d+ source modules\.$/)
}, 30_000)

test("a nonexistent root fails instead of reporting an empty check as success", async () => {
  const root = join(tmpdir(), "tend-boundaries-missing-" + Math.random().toString(36).slice(2))
  const result = await cli(root)
  expect(result.exit).toBe(1)
  expect(result.stdout).toBe("")
  expect(result.violations).toEqual([`${root}: no apps/ or packages/ tree to check`])
})

test("a tree with neither apps/ nor packages/ fails even when other roots hold modules", async () => {
  const root = await tree({
    "examples/stations/delivery/station.tsx": `export const station = () => "plain"\n`,
    "tooling/visual/shot.ts": `export const shot = 1\n`,
  })
  const result = await check(root)
  expect(result).toEqual({ missing: `${root}: no apps/ or packages/ tree to check`, violations: [], modules: 0 })
})

test("a tree whose roots hold no modules fails rather than counting zero", async () => {
  const root = await tree({ "apps/daemon/README.md": "no sources here\n", "packages/kit/package.json": "{}\n" })
  const result = await check(root)
  expect(result).toEqual({ missing: `${root}: no source modules found under apps/, packages/, examples/ or tooling/`, violations: [], modules: 0 })
})

test("a missing optional root is tolerated while the present ones are checked", async () => {
  const root = await tree({ "apps/daemon/src/runtime/owner.ts": daemonOwner })
  const result = await check(root)
  expect(result).toEqual({ violations: [], modules: 1 })
})

test("a readdir failure other than a missing root still fails the check", async () => {
  const root = await tree({ "packages/kit/src/token.ts": plainKit, apps: "not a directory\n" })
  await expect(checkBoundaries(root)).rejects.toThrow(/ENOTDIR/)
  const result = await cli(root)
  expect(result.exit).not.toBe(0)
  expect(result.stdout).toBe("")
  expect(result.violations.join("\n")).toMatch(/ENOTDIR/)
})

const vanishing = (target: string): BoundaryFilesystem => ({
  readdir: (path, options) => {
    if (path === target) rmSync(path, { recursive: true, force: true })
    return readdir(path, options)
  },
  readFile: (path, encoding) => readFile(path, encoding),
})

test("a directory that vanishes once the walk has begun fails the check instead of skipping the rest of the root", async () => {
  const root = await tree({
    "packages/kit/src/token.ts": plainKit,
    "examples/a-gone/keep.ts": plainKit,
    "examples/z-station/tend.station.ts": `import { Effect } from "effect"\nexport const x = Effect.void\n`,
  })
  const intact = await check(root)
  expect(intact.missing).toBeUndefined()
  expect(intact.violations).toEqual(["examples/z-station/tend.station.ts: code outside the daemon runtime imports effect"])
  const gone = join(root, "examples", "a-gone")
  const failure = await checkBoundaries(root, vanishing(gone)).then(() => undefined, (error: unknown) => error)
  expect(failure).toBeInstanceOf(Error)
  expect((failure as NodeJS.ErrnoException).code).toBe("ENOENT")
  expect(String(failure)).toContain("a-gone")
})

test("a literal require of effect outside the daemon is a violation, in a package and in an authored station", async () => {
  const root = await tree({
    "packages/kit/src/clock.ts": `const { Effect } = require("effect")\nexport const tick = Effect.void\n`,
    "examples/late/tend.station.ts": `const Schedule = require("effect/Schedule")\nexport const cadence = Schedule.spaced("1 second")\n`,
    "apps/daemon/src/runtime/owner.ts": `const { Effect } = require("effect")\nexport const owner = Effect.void\n`,
  })
  const result = await check(root)
  expect(result.missing).toBeUndefined()
  expect(result.violations).toEqual([
    "examples/late/tend.station.ts: code outside the daemon runtime imports effect/Schedule",
    "packages/kit/src/clock.ts: code outside the daemon runtime imports effect",
  ])
})

test("a require whose argument is not a literal is not read as a boundary crossing", async () => {
  const root = await tree({
    "packages/kit/src/clock.ts": `const name = "eff" + "ect"\nexport const load = () => require(name)\n`,
    "apps/daemon/src/runtime/owner.ts": daemonOwner,
  })
  const result = await check(root)
  expect(result).toEqual({ violations: [], modules: 2 })
})

test("the garden views are drawn by the renderer only: the wire, the SDK and the daemon never import them", async () => {
  const board = `export const board = 1\n`
  const root = await tree({
    "packages/gardens/src/board.ts": board,
    "packages/protocol/src/garden-board.ts": `import { board } from "../../gardens/src/board"\nexport const wire = board\n`,
    "packages/tend/src/config.ts": `import type { board } from "../../gardens/src/board"\nexport type Config = typeof board\n`,
    "apps/daemon/src/gardens/gardens.ts": `import { board } from "../../../../packages/gardens/src/board"\nexport const held = board\n`,
    "packages/renderer/src/app/GardenApp.ts": `import { board } from "../../../gardens/src/board"\nexport const drawn = board\n`,
  })
  expect((await check(root)).violations).toEqual([
    "apps/daemon/src/gardens/gardens.ts: only the renderer draws the garden views, and this imports packages/gardens/src/board.ts",
    "packages/protocol/src/garden-board.ts: only the renderer draws the garden views, and this imports packages/gardens/src/board.ts",
    "packages/tend/src/config.ts: only the renderer draws the garden views, and this imports packages/gardens/src/board.ts",
  ])
})

test("mermaid is imported only by the renderer's lazy diagram module", async () => {
  const root = await tree({
    "apps/daemon/src/boards/diagram.ts": `import mermaid from "mermaid"\nexport const draw = mermaid.render\n`,
    "packages/boards/src/board-mermaid.ts": `import type { MermaidConfig } from "mermaid/dist/config.type"\nexport type Config = MermaidConfig\n`,
    "packages/kit/src/board-authoring/board-actions.ts": `export const load = () => import("mermaid")\n`,
    "packages/renderer/src/boards/BoardCanvas.tsx": `export const load = () => import("mermaid")\n`,
    "packages/tend/src/diagram-parse.ts": `import { parse } from "@mermaid-js/parser"\nexport const read = parse\n`,
    "examples/stations/workers/diagram.ts": `const mermaid = require("mermaid")\nexport const draw = mermaid\n`,
    "packages/renderer/src/boards/mermaid-render.ts": `export const loadMermaid = async () => (await import("mermaid")).default\n`,
    "packages/kit/src/mermaid-ish.ts": `import { mermaidish } from "mermaid-ish"\nexport const x = mermaidish\n`,
  })
  const result = await check(root)
  expect(result.violations).toEqual([
    "apps/daemon/src/boards/diagram.ts: only packages/renderer/src/boards/mermaid-render.ts may import mermaid",
    "examples/stations/workers/diagram.ts: only packages/renderer/src/boards/mermaid-render.ts may import mermaid",
    "packages/boards/src/board-mermaid.ts: only packages/renderer/src/boards/mermaid-render.ts may import mermaid/dist/config.type",
    "packages/kit/src/board-authoring/board-actions.ts: only packages/renderer/src/boards/mermaid-render.ts may import mermaid",
    "packages/renderer/src/boards/BoardCanvas.tsx: only packages/renderer/src/boards/mermaid-render.ts may import mermaid",
    "packages/tend/src/diagram-parse.ts: only packages/renderer/src/boards/mermaid-render.ts may import @mermaid-js/parser",
  ])
})
