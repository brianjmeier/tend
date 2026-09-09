import { afterEach, expect, test } from "bun:test"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"

const checker = join(import.meta.dir, "check-boundaries.ts")
const repository = resolve(import.meta.dir, "..")
const roots: string[] = []
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }) })

// A fixture tree is the only input; the checker never resolves the packages it names.
const tree = async (files: Record<string, string>) => {
  const root = await mkdtemp(join(tmpdir(), "tend-boundaries-"))
  roots.push(root)
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true })
    await writeFile(join(root, path), text)
  }
  return root
}
const check = async (root: string) => {
  const child = Bun.spawn([process.execPath, checker, root], { stdout: "pipe", stderr: "pipe" })
  const [stdout, stderr, exit] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
  return { exit, stdout: stdout.trim(), violations: stderr.trim().split("\n").filter(Boolean).sort() }
}

const daemonOwner = `import { Effect, Scope } from "effect"\nexport const owner = Effect.scoped(Scope.make())\n`
const plainKit = `export const token = "--tend-space-1"\n`

test("a shared package that imports effect as a value fails the check", async () => {
  const root = await tree({
    "apps/daemon/src/runtime/owner.ts": daemonOwner,
    "packages/kit/src/token.ts": plainKit,
    "packages/tend/src/retry.ts": `import { Schedule } from "effect"\nexport const retry = Schedule.spaced("1 second")\n`,
  })
  const result = await check(root)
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
  expect(result.exit).toBe(1)
  expect(result.violations).toEqual([
    "packages/boards/src/shape.ts: code outside the daemon runtime imports effect/Schedule",
    "packages/protocol/src/scope.ts: code outside the daemon runtime imports effect",
  ])
})

test("an authored example context and tooling are walked for the effect rule only", async () => {
  const root = await tree({
    "apps/daemon/src/runtime/owner.ts": daemonOwner,
    "packages/kit/src/token.ts": plainKit,
    "examples/contexts/delivery/context.tsx": `import { Effect } from "effect"\nexport const context = () => Effect.void\n`,
    // The existing native rule stays scoped to apps/ and packages/; tooling is walked for effect only.
    "tooling/build/sidecar.ts": `import { invoke } from "@tauri-apps/api/core"\nimport { Effect } from "effect/Effect"\nexport const build = () => invoke("build", Effect.void)\n`,
    "tooling/visual/shot.ts": `import { token } from "../../packages/kit/src/token"\nexport const shot = token\n`,
  })
  const result = await check(root)
  expect(result.exit).toBe(1)
  expect(result.violations).toEqual([
    "examples/contexts/delivery/context.tsx: code outside the daemon runtime imports effect",
    "tooling/build/sidecar.ts: code outside the daemon runtime imports effect/Effect",
  ])
})

test("a clean tree passes, counting every walked module, and daemon owners may use effect", async () => {
  const root = await tree({
    "apps/daemon/src/runtime/owner.ts": daemonOwner,
    "apps/daemon/src/runtime/scope.ts": `import type { Scope } from "effect"\nexport type Owned = Scope.Scope\n`,
    "packages/kit/src/token.ts": plainKit,
    "examples/contexts/delivery/context.tsx": `export const context = () => "plain async authoring"\n`,
    "tooling/visual/shot.ts": `export const shot = 1\n`,
    "tooling/visual/shot.test.ts": `import { Effect } from "effect"\n`,
  })
  const result = await check(root)
  expect(result.exit).toBe(0)
  expect(result.violations).toEqual([])
  expect(result.stdout).toBe("Architecture boundaries checked across 5 source modules.")
})

test("the repository itself keeps effect inside apps/daemon/src", async () => {
  const result = await check(repository)
  expect(result.violations).toEqual([])
  expect(result.exit).toBe(0)
  expect(result.stdout).toMatch(/^Architecture boundaries checked across \d+ source modules\.$/)
}, 30_000)
