import { afterEach, expect, test } from "bun:test"
import { rmSync } from "node:fs"
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"

import { checkBoundaries, type BoundaryFilesystem } from "./check-boundaries"

const checker = join(import.meta.dir, "check-boundaries.ts")
const repository = resolve(import.meta.dir, "..")
const OPENUI_ALONE = "OpenUI is read by packages/kit/src/language.ts and drawn by apps/app/src/descriptions/description.tsx, drawn.tsx and parts/drawing.tsx alone, and this imports"
const DRAWING_TAKES = "a part's drawing takes what it needs from drawn() and the kit's index, and this imports"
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
const CARRIES_NOTHING = { "tooling/render-carried.json": JSON.stringify({ drawings: [], oldDrawing: [], host: [] }) }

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

test("the repository itself keeps effect inside its daemon", async () => {
  const result = await cli(repository)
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

test("the kit is read without React: its package imports neither React nor the React renderer, while the page that draws it may", async () => {
  const root = await tree({
    ...CARRIES_NOTHING,
    "packages/kit/src/language.ts": `import { defineComponent } from "@openuidev/lang-core"\nexport const part = defineComponent\n`,
    "packages/kit/src/drawn.tsx": `import { useState } from "react"\nexport const drawn = useState\n`,
    "packages/kit/src/mounted.ts": `import { createRoot } from "react-dom/client"\nexport const mounted = createRoot\n`,
    "packages/kit/src/rendered.ts": `import { Renderer } from "@openuidev/react-lang"\nexport const rendered = Renderer\n`,
    "apps/app/src/descriptions/drawn.tsx": `import { Renderer } from "@openuidev/react-lang"\nimport { useState } from "react"\nexport const drawn = [Renderer, useState]\n`,
  })
  const result = await check(root)
  expect(result.violations).toEqual([
    "packages/kit/src/drawn.tsx: the kit is read without React, and this imports react",
    "packages/kit/src/mounted.ts: the kit is read without React, and this imports react-dom/client",
    `packages/kit/src/rendered.ts: ${OPENUI_ALONE} @openuidev/react-lang`,
    "packages/kit/src/rendered.ts: the kit is read without React, and this imports @openuidev/react-lang",
  ])
})

test("OpenUI is read by the kit's language module and drawn by the app's descriptions: nothing else imports it", async () => {
  const root = await tree({
    ...CARRIES_NOTHING,
    "packages/kit/src/language.ts": `import { createParser } from "@openuidev/lang-core"\nexport const parser = createParser\n`,
    "packages/kit/src/check.ts": `import { tokenize } from "@openuidev/lang-core"\nexport const tokens = tokenize\n`,
    "packages/kit/src/part.ts": `import type { DefinedComponent } from "@openuidev/lang-core"\nexport type Part = DefinedComponent\n`,
    "packages/tend/src/describe.ts": `import { mergeStatements } from "@openuidev/lang-core"\nexport const merge = mergeStatements\n`,
    "apps/daemon/src/descriptions/index.ts": `import { split } from "@openuidev/lang-core"\nexport const statements = split\n`,
    "apps/app/src/shell/shell.tsx": `import { Renderer } from "@openuidev/react-lang"\nexport const drawn = Renderer\n`,
    "apps/app/src/descriptions/description.tsx": `import { Renderer } from "@openuidev/react-lang"\nexport const drawn = Renderer\n`,
    "apps/app/src/descriptions/drawn.tsx": `import { createLibrary } from "@openuidev/react-lang"\nexport const library = createLibrary\n`,
    "apps/app/src/descriptions/parts/drawing.tsx": `import { defineComponent, useTriggerAction } from "@openuidev/react-lang"\nexport const drawn = [defineComponent, useTriggerAction]\n`,
    "apps/app/src/descriptions/parts/press/press.tsx": `import { useTriggerAction } from "@openuidev/react-lang"\nexport const press = useTriggerAction\n`,
    "apps/app/src/descriptions/live.tsx": `import type { ActionEvent } from "@openuidev/react-lang"\nexport type Event = ActionEvent\n`,
  })
  expect((await check(root)).violations).toEqual([
    `apps/app/src/descriptions/live.tsx: ${OPENUI_ALONE} @openuidev/react-lang`,
    `apps/app/src/descriptions/parts/press/press.tsx: ${OPENUI_ALONE} @openuidev/react-lang`,
    `apps/app/src/shell/shell.tsx: ${OPENUI_ALONE} @openuidev/react-lang`,
    `apps/daemon/src/descriptions/index.ts: ${OPENUI_ALONE} @openuidev/lang-core`,
    `packages/kit/src/check.ts: ${OPENUI_ALONE} @openuidev/lang-core`,
    `packages/kit/src/part.ts: ${OPENUI_ALONE} @openuidev/lang-core`,
    `packages/tend/src/describe.ts: ${OPENUI_ALONE} @openuidev/lang-core`,
    "packages/tend/src/describe.ts: the SDK is carried into a person's folder without the kit, OpenUI or zod, and this imports @openuidev/lang-core",
  ])
})

test("a part's drawing takes what it needs from drawn() and the kit's index: it imports neither OpenUI, zod nor the kit's inner modules", async () => {
  const root = await tree({
    ...CARRIES_NOTHING,
    "packages/kit/src/index.ts": `export const KIT = 1\n`,
    "packages/kit/src/check.ts": `export const drawsAs = 1\n`,
    "packages/kit/src/language.ts": `export const Do = 1\n`,
    "packages/kit/src/parts/tabs/tabs.ts": `export const Tabs = 1\n`,
    "apps/app/src/descriptions/parts/drawing.tsx": `import type { z } from "zod/v4"\nimport { drawsAs } from "../../../../../packages/kit/src/check"\nexport type Props = z.ZodObject\nexport const kept = drawsAs\n`,
    "apps/app/src/descriptions/parts/fields.tsx": `import { KIT } from "../../../../../packages/kit/src/index"\nexport const fields = KIT\n`,
    "apps/app/src/descriptions/parts/tabs/tabs.tsx": `import { drawsAs } from "../../../../../../packages/kit/src/check"\nimport { Tabs } from "../../../../../../packages/kit/src/parts/tabs/tabs"\nimport { KIT } from "../../../../../../packages/kit/src/index"\nexport const tabs = [drawsAs, Tabs, KIT]\n`,
    "apps/app/src/descriptions/parts/switch/switch.tsx": `import type { z } from "zod/v4"\nimport type { Do } from "../../../../../../packages/kit/src/language"\nexport type Does = z.infer<typeof Do>\n`,
    "apps/app/src/descriptions/parts/press/press.test.tsx": `import { z } from "zod/v4"\nimport { drawsAs } from "../../../../../../packages/kit/src/check"\nexport const tested = [z, drawsAs]\n`,
  })
  expect((await check(root)).violations).toEqual([
    `apps/app/src/descriptions/parts/switch/switch.tsx: ${DRAWING_TAKES} packages/kit/src/language.ts`,
    `apps/app/src/descriptions/parts/switch/switch.tsx: ${DRAWING_TAKES} zod/v4`,
    `apps/app/src/descriptions/parts/tabs/tabs.tsx: ${DRAWING_TAKES} packages/kit/src/check.ts`,
  ])
})

test("the repository's own drawings import neither OpenUI, zod nor the kit's inner modules", async () => {
  expect((await check(repository)).violations.filter((one) => one.includes(DRAWING_TAKES) || one.includes(OPENUI_ALONE))).toEqual([])
})

const DRAWINGS_RULE = "a part's drawing is reached through apps/app/src/descriptions/drawn.tsx alone, and this imports"
const OLD_DRAWING_RULE = "the descriptions draw without the old drawing in apps/app/src/board/ and apps/app/src/regions/, and this imports"
const HOST_RULE = "the host and the descriptions Tend ships (apps/app/src/shipped/) import no primitive (apps/app/src/kit/) and no screen's folder (settings, health, archive, spawn, rename, palette, kit-page, board), and this imports"
const renderTree = {
  ...CARRIES_NOTHING,
  "apps/app/src/descriptions/parts/press/press.tsx": `export const DrawnPress = 1\n`,
  "apps/app/src/descriptions/parts/head/head.tsx": `import { DrawnPress } from "../press/press"\nimport { RoleChip } from "../../../regions/role-chip"\nexport const DrawnHead = [DrawnPress, RoleChip]\n`,
  "apps/app/src/descriptions/parts/region/region.tsx": `import type { Seat } from "../../../board/board"\nexport type Held = Seat\n`,
  "apps/app/src/descriptions/parts/region/region.test.tsx": `import { GardenBoard } from "../../../board/board"\nexport const tested = GardenBoard\n`,
  "apps/app/src/descriptions/drawn.tsx": `import { DrawnPress } from "./parts/press/press"\nimport { DrawnHead } from "./parts/head/head"\nexport const DRAWINGS = [DrawnPress, DrawnHead]\n`,
  "apps/app/src/descriptions/description.tsx": `import { DRAWINGS } from "./drawn"\nexport const Description = DRAWINGS\n`,
  "apps/app/src/regions/role-chip.tsx": `export const RoleChip = 1\n`,
  "apps/app/src/board/board.tsx": `import { DrawnPress } from "../descriptions/parts/press/press"\nexport type Seat = string\nexport const GardenBoard = DrawnPress\n`,
  "apps/app/src/kit/icons.tsx": `export const Icon = 1\n`,
  "apps/app/src/settings/settings-page.tsx": `import { Icon } from "../kit/icons"\nexport const SettingsPage = Icon\n`,
  "apps/app/src/garden-app.tsx": `import { Description } from "./descriptions/description"\nimport { Icon } from "./kit/icons"\nimport { SettingsPage } from "./settings/settings-page"\nexport const GardenApp = [Description, Icon, SettingsPage]\n`,
  "apps/app/src/shipped/frame.ts": `import type { GardenBoard } from "../board/board"\nexport type Frame = typeof GardenBoard\n`,
  "apps/app/src/shipped/health.ts": `import { Icon } from "../kit/icons"\nexport const HEALTH = Icon\n`,
  "apps/app/src/frame/next.ts": `import { Icon } from "../kit/icons"\nexport const next = Icon\n`,
  "apps/app/src/garden-app.test.tsx": `import { DrawnPress } from "./descriptions/parts/press/press"\nexport const tested = DrawnPress\n`,
}

test("the render layer's rules: only the registry reaches a part's drawing, the descriptions reach no old drawing, and the host and every description Tend ships reach no primitive or screen; tests are outside them", async () => {
  const root = await tree(renderTree)
  expect((await check(root)).violations).toEqual([
    `apps/app/src/board/board.tsx: ${DRAWINGS_RULE} apps/app/src/descriptions/parts/press/press.tsx`,
    `apps/app/src/descriptions/parts/head/head.tsx: ${OLD_DRAWING_RULE} apps/app/src/regions/role-chip.tsx`,
    `apps/app/src/descriptions/parts/region/region.tsx: ${OLD_DRAWING_RULE} apps/app/src/board/board.tsx`,
    `apps/app/src/garden-app.tsx: ${HOST_RULE} apps/app/src/kit/icons.tsx`,
    `apps/app/src/garden-app.tsx: ${HOST_RULE} apps/app/src/settings/settings-page.tsx`,
    `apps/app/src/shipped/frame.ts: ${HOST_RULE} apps/app/src/board/board.tsx`,
    `apps/app/src/shipped/health.ts: ${HOST_RULE} apps/app/src/kit/icons.tsx`,
  ])
})

test("the descriptions reach no old drawing through another folder's re-export, exported binding or chain of them", async () => {
  const root = await tree({
    ...renderTree,
    "apps/app/src/relay/relay.ts": `export { GardenBoard } from "../board/board"\n`,
    "apps/app/src/relay/kept.ts": `import { RoleChip } from "../regions/role-chip"\nexport const Kept = RoleChip\n`,
    "apps/app/src/relay/far.ts": `export * from "./relay"\n`,
    "apps/app/src/descriptions/third.ts": `import { GardenBoard } from "../relay/relay"\nexport const third = GardenBoard\n`,
    "apps/app/src/descriptions/kept.ts": `import { Kept } from "../relay/kept"\nexport const kept = Kept\n`,
    "apps/app/src/descriptions/far.ts": `import { GardenBoard } from "../relay/far"\nexport const far = GardenBoard\n`,
  })
  expect((await check(root)).violations.filter((one) => one.includes(OLD_DRAWING_RULE))).toEqual([
    `apps/app/src/descriptions/far.ts: ${OLD_DRAWING_RULE} apps/app/src/board/board.tsx`,
    `apps/app/src/descriptions/kept.ts: ${OLD_DRAWING_RULE} apps/app/src/regions/role-chip.tsx`,
    `apps/app/src/descriptions/parts/head/head.tsx: ${OLD_DRAWING_RULE} apps/app/src/regions/role-chip.tsx`,
    `apps/app/src/descriptions/parts/region/region.tsx: ${OLD_DRAWING_RULE} apps/app/src/board/board.tsx`,
    `apps/app/src/descriptions/third.ts: ${OLD_DRAWING_RULE} apps/app/src/board/board.tsx`,
  ])
})

test("a crossing the render layer carries today passes while it is listed, and a listed one that no longer crosses fails until it is taken off", async () => {
  const root = await tree({
    ...renderTree,
    "tooling/render-carried.json": JSON.stringify({
      drawings: ["apps/app/src/board/board.tsx -> apps/app/src/descriptions/parts/press/press.tsx"],
      oldDrawing: ["apps/app/src/descriptions/parts/head/head.tsx -> apps/app/src/regions/role-chip.tsx", "apps/app/src/descriptions/parts/piece/piece.tsx -> apps/app/src/regions/role-chip.tsx"],
      host: ["apps/app/src/garden-app.tsx -> apps/app/src/kit/icons.tsx", "apps/app/src/garden-app.tsx -> apps/app/src/spawn/spawn.tsx", "apps/app/src/shipped/frame.ts -> apps/app/src/board/board.tsx", "apps/app/src/shipped/health.ts -> apps/app/src/kit/icons.tsx"],
    }),
  })
  expect((await check(root)).violations).toEqual([
    `apps/app/src/descriptions/parts/region/region.tsx: ${OLD_DRAWING_RULE} apps/app/src/board/board.tsx`,
    `apps/app/src/garden-app.tsx: ${HOST_RULE} apps/app/src/settings/settings-page.tsx`,
    "tooling/render-carried.json: host lists apps/app/src/garden-app.tsx -> apps/app/src/spawn/spawn.tsx, which no longer crosses; take it off the list",
    "tooling/render-carried.json: oldDrawing lists apps/app/src/descriptions/parts/piece/piece.tsx -> apps/app/src/regions/role-chip.tsx, which no longer crosses; take it off the list",
  ])
})

test("a carried list that is not one list of crossings per rule fails the check", async () => {
  const root = await tree({ ...renderTree, "tooling/render-carried.json": JSON.stringify({ drawings: [], oldDrawing: [] }) })
  await expect(checkBoundaries(root)).rejects.toThrow(`tooling/render-carried.json holds { "drawings": ["from -> to", ...], "oldDrawing": ["from -> to", ...], "host": ["from -> to", ...] } and nothing else`)
  const listed = await tree({ ...renderTree, "tooling/render-carried.json": JSON.stringify({ drawings: [1], oldDrawing: [], host: [] }) })
  await expect(checkBoundaries(listed)).rejects.toThrow("tooling/render-carried.json holds")
})

test("the repository's render layer crosses only where its carried list says, and every listed crossing still occurs", async () => {
  expect((await check(repository)).violations.filter((one) => [DRAWINGS_RULE, OLD_DRAWING_RULE, HOST_RULE, "render-carried.json"].some((rule) => one.includes(rule)))).toEqual([])
})

test("the SDK carried into a person's folder imports neither the kit, OpenUI nor zod, while its tests and the daemon may", async () => {
  const root = await tree({
    "packages/kit/src/index.ts": `export const merged = 1\n`,
    "packages/tend/src/describe.ts": `import { merged } from "../../kit/src/index"\nexport const keep = merged\n`,
    "packages/tend/src/testing/garden.ts": `import type { z } from "zod/v4"\nexport type Shape = z.ZodType\n`,
    "packages/protocol/src/described.ts": `import { z } from "zod"\nexport const text = z.string()\n`,
    "packages/world/src/words.ts": `import { tokenize } from "@openuidev/lang-core"\nexport const words = tokenize\n`,
    "packages/tend/src/describe.test.ts": `import { merged } from "../../kit/src/index"\nexport const kept = merged\n`,
    "apps/daemon/src/compose.ts": `import { merged } from "../../../packages/kit/src/index"\nexport const bound = merged\n`,
  })
  expect((await check(root)).violations).toEqual([
    "packages/protocol/src/described.ts: the SDK is carried into a person's folder without the kit, OpenUI or zod, and this imports zod",
    "packages/tend/src/describe.ts: the SDK is carried into a person's folder without the kit, OpenUI or zod, and this imports packages/kit/src/index.ts",
    "packages/tend/src/testing/garden.ts: the SDK is carried into a person's folder without the kit, OpenUI or zod, and this imports zod/v4",
    `packages/world/src/words.ts: ${OPENUI_ALONE} @openuidev/lang-core`,
    "packages/world/src/words.ts: the SDK is carried into a person's folder without the kit, OpenUI or zod, and this imports @openuidev/lang-core",
  ])
})

test("the repository's own SDK imports neither the kit, OpenUI nor zod", async () => {
  expect((await check(repository)).violations.filter((one) => one.includes("the SDK is carried"))).toEqual([])
})

const anApp = { "apps/daemon/src/main.ts": `export const main = 1\n` }

const roleFile = (id: string, tools: readonly string[], body: string, head = "", carries: readonly string[] = []) =>
  `import { defineRole } from "tend"\n${head}\nconst WORDS = \`${body}\`\n\nexport default defineRole({\n  id: "${id}",\n  tools: ${JSON.stringify(tools)},\n  listens: [],\n  skills: [{ name: "work", description: "How you work.", body: WORDS }],\n  settings: [],\n  secrets: [],\n  template: "garden",\n  helpers: [],\n  carries: ${JSON.stringify(carries)},\n  worksIn: { kind: "folder" }, programTools: "all",\n})\n`

const shelf = `import { defineToolkit } from "tend"\nexport default defineToolkit({ id: "shelf", base: true, tools: {} })\n`

test("a role's file that imports another role's file fails the check, naming the file and the line", async () => {
  const root = await tree({
    ...anApp,
    "roles/keeper/index.ts": roleFile("keeper", [], "Keep the shelf.", `import { WORDS as THEIRS } from "../lender/index"\n`),
    "roles/lender/index.ts": roleFile("lender", [], "Lend the jars."),
  })
  const result = await cli(root)
  expect([result.exit, result.violations]).toEqual([1, ["roles/keeper/index.ts:2: imports ../lender/index: a role's file imports no other role's file: only a toolkit's file names two roles together"]])
})

test("a role's file that imports a toolkit's file, where its parts are, fails the check", async () => {
  const root = await tree({
    ...anApp,
    "toolkits/loop/index.ts": `export const parts = {}\n`,
    "roles/keeper.ts": roleFile("keeper", [], "Keep the shelf.", `import { parts } from "../toolkits/loop/index"\n`),
  })
  expect((await check(root)).violations).toEqual(["roles/keeper.ts:2: imports ../toolkits/loop/index: a role's file imports no toolkit's file, where its parts and code are: a role names tools by their call"])
})

test("a role's words that name a tool it does not pick fail the check at that line; a tool it picks, a toolkit it carries and a toolkit every role holds pass", async () => {
  const root = await tree({
    ...anApp,
    "toolkits/shelf/index.ts": shelf,
    "roles/keeper/index.ts": roleFile("keeper", ["jars.count"], "Count with \\`jars.count\\`, look with \\`shelf.look\\`, lend with \\`loans.lend\\`.\n\nThen hand it in with \\`review-loop.handIn\\`.", "", ["loans"]),
  })
  expect((await check(root)).violations).toEqual(["roles/keeper/index.ts:5: names review-loop.handIn, which the role does not pick, carry or hold from a toolkit every role holds: a role's words name only the tools it is listed"])
})

test("a role's words that name another role fail the check at each line, in any case and in the plural; its own name and a longer role's name holding it pass", async () => {
  const root = await tree({
    ...anApp,
    "roles/reviewer/index.ts": roleFile("reviewer", [], "You are a Reviewer.\nThe safety-reviewer judges calls.\nThe Builders wait for you."),
    "roles/builder/index.ts": roleFile("builder", [], "Build the shelf."),
    "roles/safety-reviewer/index.ts": roleFile("safety-reviewer", [], "Judge calls."),
  })
  expect((await check(root)).violations).toEqual([
    "roles/reviewer/index.ts:5: names the role builder: a role's words name no other role: what it hands on and who receives it is a toolkit's to say",
    "roles/reviewer/index.ts:4: names the role safety-reviewer: a role's words name no other role: what it hands on and who receives it is a toolkit's to say",
  ].sort())
})

const roleSaying = (id: string, head: string, body: string) =>
  `import { defineRole } from "tend"\n${head}\nexport default defineRole({\n  id: "${id}",\n  tools: [],\n  listens: [],\n  skills: [{ name: "work", description: "How you work.", body: ${body} }],\n  settings: [],\n  secrets: [],\n  template: "garden",\n  helpers: [],\n  carries: [],\n  worksIn: { kind: "folder" }, programTools: "all",\n})\n`

test("a role's words kept in another file beside it, imported under any name or put in through a template, are read where they are kept and fail the check at that file's line", async () => {
  const root = await tree({
    ...anApp,
    "roles/keeper/index.ts": roleSaying("keeper", `import { KEEPING as SAID } from "./words"\nimport { LENDING } from "./more/lending"\n`, "`${SAID}\\n\\n${LENDING}`"),
    "roles/keeper/words.ts": "export const KEEPING = `Keep the shelf.\\nThen lend with \\`loans.lend\\`.`\n",
    "roles/keeper/more/lending.ts": "import { ASKING } from \"../asking\"\nexport const LENDING = `The Builders wait. ${ASKING}`\n",
    "roles/keeper/asking.ts": "export const ASKING = \"Ask with `asks.raise`.\"\n",
    "roles/builder/index.ts": roleFile("builder", [], "Build the shelf."),
  })
  expect((await check(root)).violations).toEqual([
    "roles/keeper/asking.ts:1: names asks.raise, which the role does not pick, carry or hold from a toolkit every role holds: a role's words name only the tools it is listed",
    "roles/keeper/more/lending.ts:2: names the role builder: a role's words name no other role: what it hands on and who receives it is a toolkit's to say",
    "roles/keeper/words.ts:1: names loans.lend, which the role does not pick, carry or hold from a toolkit every role holds: a role's words name only the tools it is listed",
  ])
})

test("a role's words read through a namespace import of the file beside it fail the check at that file's line", async () => {
  const root = await tree({
    ...anApp,
    "roles/keeper/index.ts": roleSaying("keeper", `import * as said from "./words"\n`, "said.KEEPING"),
    "roles/keeper/words.ts": "export const KEEPING = \"Lend with `loans.lend`.\"\n",
  })
  expect((await check(root)).violations).toEqual([
    "roles/keeper/words.ts:1: names loans.lend, which the role does not pick, carry or hold from a toolkit every role holds: a role's words name only the tools it is listed",
  ])
})

test("a role's file that imports another role's file or a toolkit's file with import() fails the check like a static import", async () => {
  const root = await tree({
    ...anApp,
    "toolkits/loop/index.ts": `export const parts = {}\n`,
    "roles/keeper/index.ts": roleFile("keeper", [], "Keep the shelf.", `export const later = async () => [await import("../lender/index"), await import("../../toolkits/loop/index")]\n`),
    "roles/lender/index.ts": roleFile("lender", [], "Lend the jars."),
  })
  expect((await check(root)).violations).toEqual([
    "roles/keeper/index.ts:2: imports ../../toolkits/loop/index: a role's file imports no toolkit's file, where its parts and code are: a role names tools by their call",
    "roles/keeper/index.ts:2: imports ../lender/index: a role's file imports no other role's file: only a toolkit's file names two roles together",
  ])
})

test("the roles in the tree and in tests/own keep apart: no rule about roles fails on them", async () => {
  expect((await check(repository)).violations.filter((one) => /^(roles|tests\/own\/roles)\//.test(one))).toEqual([])
})

test("the relay knows Cloudflare in its Worker alone: nothing else imports Cloudflare's modules, and no module imports the Worker", async () => {
  const root = await tree({
    "apps/relay/src/worker.ts": `import { DurableObject } from "cloudflare:workers"\nimport { core } from "./core"\nexport const door = [DurableObject, core]\n`,
    "apps/relay/src/core.ts": `export const core = 1\n`,
    "apps/relay/src/program.ts": `import { door } from "./worker"\nexport const program = door\n`,
    "apps/relay/src/env.ts": `import { env } from "cloudflare:workers"\nexport const read = env\n`,
    "packages/protocol/src/relay.ts": `import type { Rule } from "@cloudflare/workers-types"\nexport type Kept = Rule\n`,
    "apps/relay/src/worker.test.ts": `import { door } from "./worker"\nexport const tested = door\n`,
  })
  const result = await check(root)
  expect(result.violations).toEqual([
    "apps/relay/src/env.ts: only the relay's Cloudflare adapter (apps/relay/src/worker.ts, apps/relay/src/alarm.ts) may import cloudflare:workers",
    "apps/relay/src/program.ts: imports apps/relay/src/worker.ts, which only Cloudflare runs",
    "packages/protocol/src/relay.ts: only the relay's Cloudflare adapter (apps/relay/src/worker.ts, apps/relay/src/alarm.ts) may import @cloudflare/workers-types",
  ])
})

test("the relay's Cloudflare adapter is worker.ts and alarm.ts: no other file uses a Cloudflare global, imports wrangler's or miniflare's modules, or imports the adapter by any path", async () => {
  const root = await tree({
    "apps/relay/src/worker.ts": `import { alarmTimers } from "./alarm"\nconst pair = new WebSocketPair()\nexport const door = [alarmTimers, pair, caches]\n`,
    "apps/relay/src/alarm.ts": `export const alarmTimers = (state: DurableObjectState) => state\n`,
    "apps/relay/src/core.ts": `export const pair = new WebSocketPair()\nexport const kept = caches.default\nexport const read = (state: DurableObjectState) => state\nexport const own = globalThis.HTMLRewriter\nexport const named = globalThis["DurableObject"]\nexport const fine = { caches: 1 }.caches\n`,
    "apps/relay/src/program.ts": `import { alarmTimers } from "./alarm"\nimport { door } from "apps/relay/src/worker"\nexport const program = [alarmTimers, door]\n`,
    "apps/relay/src/dev.ts": `import { unstable_dev } from "wrangler/dev"\nimport { Miniflare } from "miniflare"\nexport const dev = [unstable_dev, Miniflare]\n`,
  })
  const result = await check(root)
  expect(result.violations.filter((one) => one.startsWith("apps/relay/"))).toEqual([
    "apps/relay/src/core.ts:1: uses WebSocketPair, a Cloudflare global only the relay's Cloudflare adapter (apps/relay/src/worker.ts, apps/relay/src/alarm.ts) may use",
    "apps/relay/src/core.ts:2: uses caches, a Cloudflare global only the relay's Cloudflare adapter (apps/relay/src/worker.ts, apps/relay/src/alarm.ts) may use",
    "apps/relay/src/core.ts:3: uses DurableObjectState, a Cloudflare global only the relay's Cloudflare adapter (apps/relay/src/worker.ts, apps/relay/src/alarm.ts) may use",
    "apps/relay/src/core.ts:4: uses HTMLRewriter, a Cloudflare global only the relay's Cloudflare adapter (apps/relay/src/worker.ts, apps/relay/src/alarm.ts) may use",
    "apps/relay/src/core.ts:5: uses DurableObject, a Cloudflare global only the relay's Cloudflare adapter (apps/relay/src/worker.ts, apps/relay/src/alarm.ts) may use",
    "apps/relay/src/dev.ts: only the relay's Cloudflare adapter (apps/relay/src/worker.ts, apps/relay/src/alarm.ts) may import miniflare",
    "apps/relay/src/dev.ts: only the relay's Cloudflare adapter (apps/relay/src/worker.ts, apps/relay/src/alarm.ts) may import wrangler/dev",
    "apps/relay/src/program.ts: imports apps/relay/src/alarm.ts, which only Cloudflare runs",
    "apps/relay/src/program.ts: imports apps/relay/src/worker, which only Cloudflare runs",
  ])
})

test("a part's drawing re-exported by any descriptions file but the registry is a crossing, however it is re-exported, and a dynamic import or an index of a part from outside is one too", async () => {
  const root = await tree({
    ...CARRIES_NOTHING,
    "apps/app/src/descriptions/parts/press/press.tsx": `export const DrawnPress = 1\nexport type Pressing = number\n`,
    "apps/app/src/descriptions/parts/zz/index.ts": `export const Zz = 1\n`,
    "apps/app/src/descriptions/drawn.tsx": `export { DrawnPress } from "./parts/press/press"\n`,
    "apps/app/src/descriptions/launder.ts": `export { DrawnPress } from "./parts/press/press"\n`,
    "apps/app/src/descriptions/launder-all.ts": `export * from "./parts/press/press"\n`,
    "apps/app/src/descriptions/launder-type.ts": `export type { Pressing } from "./parts/press/press"\n`,
    "apps/app/src/descriptions/launder-held.ts": `import { DrawnPress } from "./parts/press/press"\nexport { DrawnPress as Held }\n`,
    "apps/app/src/descriptions/uses.ts": `import { DrawnPress } from "./parts/press/press"\nexport const used = DrawnPress + 1\n`,
    "apps/app/src/health/health.tsx": `import { DrawnPress } from "../descriptions/launder"\nimport { used } from "../descriptions/uses"\nexport const Health = [DrawnPress, used]\n`,
    "apps/app/src/archive/archive.tsx": `export const later = () => import("../descriptions/parts/press/press")\nimport "../descriptions/parts/zz"\n`,
  })
  expect((await check(root)).violations).toEqual([
    `apps/app/src/archive/archive.tsx: ${DRAWINGS_RULE} apps/app/src/descriptions/parts/press/press.tsx`,
    `apps/app/src/archive/archive.tsx: ${DRAWINGS_RULE} apps/app/src/descriptions/parts/zz/index.ts`,
    `apps/app/src/descriptions/launder-all.ts: ${DRAWINGS_RULE} apps/app/src/descriptions/parts/press/press.tsx`,
    `apps/app/src/descriptions/launder-held.ts: ${DRAWINGS_RULE} apps/app/src/descriptions/parts/press/press.tsx`,
    `apps/app/src/descriptions/launder-type.ts: ${DRAWINGS_RULE} apps/app/src/descriptions/parts/press/press.tsx`,
    `apps/app/src/descriptions/launder.ts: ${DRAWINGS_RULE} apps/app/src/descriptions/parts/press/press.tsx`,
  ])
})

test("the repository's own carried list is required: checking the repository with no render-carried.json fails", async () => {
  const gone: BoundaryFilesystem = {
    readdir: (path, options) => readdir(path, options),
    readFile: (path, encoding) => (path === join(repository, "tooling/render-carried.json") ? Promise.reject(Object.assign(new Error("gone"), { code: "ENOENT" })) : readFile(path, encoding)),
  }
  await expect(checkBoundaries(repository, gone)).rejects.toThrow("tooling/render-carried.json is missing, and the repository carries its render layer's crossings there")
})

test("a scratch tree whose carried list is empty carries nothing, so each crossing in it fails", async () => {
  const root = await tree({ ...CARRIES_NOTHING, "apps/app/src/health/health.tsx": `import { DrawnPress } from "../descriptions/parts/press/press"\nexport const Health = DrawnPress\n`, "apps/app/src/descriptions/parts/press/press.tsx": `export const DrawnPress = 1\n` })
  expect((await check(root)).violations).toEqual([`apps/app/src/health/health.tsx: ${DRAWINGS_RULE} apps/app/src/descriptions/parts/press/press.tsx`])
})

test("a descriptions file that exports a part's drawing under a binding of its own, or one made from it, is a crossing; one that only uses it is not", async () => {
  const root = await tree({
    "tooling/render-carried.json": JSON.stringify({ drawings: [], oldDrawing: [], host: [] }),
    "apps/app/src/descriptions/parts/press/press.tsx": `export const DrawnPress = 1\n`,
    "apps/app/src/descriptions/drawn.tsx": `export { DrawnPress } from "./parts/press/press"\n`,
    "apps/app/src/descriptions/launder-const.ts": `import { DrawnPress } from "./parts/press/press"\nexport const Held = DrawnPress\n`,
    "apps/app/src/descriptions/launder-made.ts": `import { memo } from "react"\nimport { DrawnPress as Press } from "./parts/press/press"\nexport const Held = memo(Press as never)\n`,
    "apps/app/src/descriptions/launder-local.ts": `import * as press from "./parts/press/press"\nconst Kept = [press.DrawnPress]\nexport { Kept }\n`,
    "apps/app/src/descriptions/launder-default.ts": `import { DrawnPress } from "./parts/press/press"\nexport default { press: DrawnPress }\n`,
    "apps/app/src/descriptions/uses.ts": `import { DrawnPress } from "./parts/press/press"\nexport const used = DrawnPress + 1\n`,
    "apps/app/src/health/health.tsx": `import { Held } from "../descriptions/launder-const"\nexport const Health = Held\n`,
  })
  expect((await check(root)).violations).toEqual([
    `apps/app/src/descriptions/launder-const.ts: ${DRAWINGS_RULE} apps/app/src/descriptions/parts/press/press.tsx`,
    `apps/app/src/descriptions/launder-default.ts: ${DRAWINGS_RULE} apps/app/src/descriptions/parts/press/press.tsx`,
    `apps/app/src/descriptions/launder-local.ts: ${DRAWINGS_RULE} apps/app/src/descriptions/parts/press/press.tsx`,
    `apps/app/src/descriptions/launder-made.ts: ${DRAWINGS_RULE} apps/app/src/descriptions/parts/press/press.tsx`,
  ])
})

test("any tree with a descriptions folder must carry its list: a missing render-carried.json fails there, and a tree without the folder needs none", async () => {
  const described = await tree({ "apps/app/src/descriptions/parts/press/press.tsx": `export const DrawnPress = 1\n` })
  await expect(checkBoundaries(described)).rejects.toThrow("tooling/render-carried.json is missing")
  const plain = await tree({ "packages/kit/src/tokens.ts": plainKit })
  expect((await check(plain)).violations).toEqual([])
})
