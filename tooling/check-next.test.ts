import { expect, test } from "bun:test"
import { dirname, resolve } from "node:path"

import { checkNext, nodeNextFiles, type NextEntry, type NextFiles } from "./check-next"

const ROOT = "/repo"
const PACKAGE = JSON.stringify({ dependencies: { effect: "3.19.4", "@base-ui/react": "^1.8.0" }, devDependencies: { typescript: "^5.0.0" } })
const TSCONFIG = JSON.stringify({ compilerOptions: { paths: { tend: ["./packages/tend/src/index.ts"], "tend/*": ["./packages/tend/src/*.ts"] } }, include: ["**/*.ts"] })

const memory = (files: Record<string, string>, links: readonly string[] = []): NextFiles => {
  const paths = new Map(Object.entries({ "package.json": PACKAGE, ...files }).map(([path, text]) => [resolve(ROOT, path), text]))
  const linked = new Set(links.map((path) => resolve(ROOT, path)))
  const kindOf = (path: string): NextEntry["kind"] => {
    if (linked.has(path)) return "link"
    return paths.has(path) ? "file" : "directory"
  }
  return {
    list: async (directory) => {
      const entries = new Map<string, NextEntry>()
      for (const path of [...paths.keys(), ...linked]) {
        const name = path.startsWith(`${directory}/`) ? path.slice(directory.length + 1).split("/")[0]! : undefined
        if (name !== undefined) entries.set(name, { name, kind: kindOf(resolve(directory, name)) })
      }
      if (entries.size === 0) throw Object.assign(new Error(`${directory}: no such directory`), { code: "ENOENT" })
      return [...entries.values()]
    },
    read: async (path) => {
      const text = paths.get(path)
      if (text === undefined) throw Object.assign(new Error(`${path}: no such file`), { code: "ENOENT" })
      return text
    },
  }
}

const violations = async (files: Record<string, string>, links: readonly string[] = []) => {
  const result = await checkNext(ROOT, memory({ "next/tsconfig.json": TSCONFIG, ...files }, links))
  if (result.kind === "missing") throw new Error(result.why)
  return [...result.violations].sort()
}

test("a folder that imports only itself, installed packages and the platform passes, and says how many files it read", async () => {
  const result = await checkNext(ROOT, memory({
    "next/tsconfig.json": TSCONFIG,
    "next/packages/tend/src/index.ts": `export { defineTool } from "./tool"\n`,
    "next/packages/tend/src/tool.ts": `import { readFile } from "node:fs/promises"\nimport { Effect } from "effect"\nimport { Menu } from "@base-ui/react/menu"\nimport { test } from "bun:test"\nexport const defineTool = () => [readFile, Effect, Menu, test]\n`,
    "next/roles/builder/role.ts": `import { defineTool } from "tend"\nimport type { Cx } from "tend/cx"\nexport const role = defineTool as unknown as Cx\n`,
  }))
  expect(result).toEqual({ kind: "checked", files: 4, violations: [] })
})

test("a relative import that leaves the folder fails, whether it is a value, a type, an export, a dynamic import or a require", async () => {
  expect(await violations({
    "next/packages/a/src/value.ts": `import { wire } from "../../../../packages/protocol/src/client"\nexport const a = wire\n`,
    "next/packages/a/src/type.ts": `import type { Wire } from "../../../../packages/protocol/src/client"\nexport type A = Wire\n`,
    "next/packages/a/src/inline.ts": `export type A = import("../../../../packages/kit/src/index").Kit\n`,
    "next/packages/a/src/again.ts": `export * from "../../../../packages/tend/src/index"\n`,
    "next/packages/a/src/later.ts": `export const a = () => import("../../../../apps/daemon/src/state/tendies")\n`,
    "next/packages/a/src/old.ts": `export const a = require("../../../../tooling/test-slots")\n`,
    "next/packages/a/src/inside.ts": `import { a } from "../../b/src/b"\nexport const c = a\n`,
    "next/packages/b/src/b.ts": `export const a = 1\n`,
  })).toEqual([
    "next/packages/a/src/again.ts: imports ../../../../packages/tend/src/index, which is outside next/",
    "next/packages/a/src/inline.ts: imports ../../../../packages/kit/src/index, which is outside next/",
    "next/packages/a/src/later.ts: imports ../../../../apps/daemon/src/state/tendies, which is outside next/",
    "next/packages/a/src/old.ts: imports ../../../../tooling/test-slots, which is outside next/",
    "next/packages/a/src/type.ts: imports ../../../../packages/protocol/src/client, which is outside next/",
    "next/packages/a/src/value.ts: imports ../../../../packages/protocol/src/client, which is outside next/",
  ])
})

test("a name the old tree answers to is refused unless the folder's own settings map it inside the folder", async () => {
  expect(await violations({
    "next/packages/a/src/kit.ts": `import { Button } from "tend/kit"\nimport { own } from "tend"\nimport { ui } from "@ui/button"\nimport path from "/etc/hosts"\nexport const a = [Button, own, ui, path]\n`,
  })).toEqual([
    "next/packages/a/src/kit.ts: imports /etc/hosts, which is outside next/",
    "next/packages/a/src/kit.ts: imports @ui/button, which is neither an installed package nor a name next/tsconfig.json maps",
  ])
})

test("the folder's settings may not reach out of it", async () => {
  const result = await checkNext(ROOT, memory({
    "next/tsconfig.json": JSON.stringify({ extends: "../tsconfig.json", compilerOptions: { paths: { tend: ["../packages/tend/src/index.ts"], inside: ["./packages/a/src/a.ts"] } }, include: ["**/*.ts", "../tooling/**/*.ts"] }),
    "next/packages/a/src/a.ts": `export const a = 1\n`,
  }))
  expect(result).toEqual({ kind: "checked", files: 2, violations: [
    "next/tsconfig.json: names ../tsconfig.json, which is outside next/",
    "next/tsconfig.json: names ../tooling/**/*.ts, which is outside next/",
    "next/tsconfig.json: names ../packages/tend/src/index.ts, which is outside next/",
  ] })
})

test("no file in the folder says the old word, in its text or its name, whatever its kind or its capitals", async () => {
  expect(await violations({
    "next/packages/a/src/a.ts": `export const a = 1\nexport const stationId = 2\nexport const otherStations = 3\n`,
    "next/packages/a/notes.md": `# Notes\n\nNothing here.\n`,
    "next/packages/a/data.json": `{ "kind": "STATION" }\n`,
    "next/packages/a/src/station-host.ts": `export const b = 1\n`,
  })).toEqual([
    `next/packages/a/data.json:1: says "station"`,
    `next/packages/a/src/a.ts:2: says "station" (2 lines)`,
    `next/packages/a/src/station-host.ts: its name says "station"`,
  ])
})

test("only the programs package's adapters module imports an adapter: an adapter imports its own folder and the package, never another adapter, and nothing else imports one", async () => {
  expect(await violations({
    "next/packages/programs/src/adapters.ts": `import { claudeCode } from "./claude-code/index"\nimport { pi } from "./pi/index"\nexport const all = [claudeCode, pi]\n`,
    "next/packages/programs/src/lines.ts": `export const lines = 1\n`,
    "next/packages/programs/src/claude-code/index.ts": `import { lines } from "../lines"\nimport { launch } from "./launch"\nexport const claudeCode = [lines, launch]\n`,
    "next/packages/programs/src/claude-code/launch.ts": `export const launch = 1\n`,
    "next/packages/programs/src/pi/index.ts": `import { launch } from "../claude-code/launch"\nexport const pi = launch\n`,
    "next/packages/programs/src/fake.ts": `import { claudeCode } from "./claude-code/index"\nexport const fake = claudeCode\n`,
    "next/apps/daemon/src/runs.ts": `import { all } from "../../../packages/programs/src/adapters"\nimport type { Hook } from "../../../packages/programs/src/pi/hook"\nexport const runs = all as unknown as Hook\n`,
  })).toEqual([
    "next/apps/daemon/src/runs.ts: imports ../../../packages/programs/src/pi/hook, inside the adapter pi: only next/packages/programs/src/adapters.ts imports an adapter",
    "next/packages/programs/src/fake.ts: imports ./claude-code/index, inside the adapter claude-code: only next/packages/programs/src/adapters.ts imports an adapter",
    "next/packages/programs/src/pi/index.ts: imports ../claude-code/launch, inside the adapter claude-code: only next/packages/programs/src/adapters.ts imports an adapter",
  ])
})

test("a link is refused, since it can point anywhere", async () => {
  expect(await violations({ "next/packages/a/src/a.ts": `export const a = 1\n` }, ["next/packages/kit"])).toEqual([
    "next/packages/kit: is a link; next/ holds only its own files",
  ])
})

test("a folder that is not there, or holds no code, does not pass", async () => {
  expect(await checkNext(ROOT, memory({ "tooling/a.ts": "export const a = 1\n" }))).toEqual({ kind: "missing", why: "/repo/next: no such folder" })
  expect(await checkNext(ROOT, memory({ "next/notes.md": "# Notes\n" }))).toEqual({ kind: "missing", why: "/repo/next: holds no TypeScript to check" })
})

test("this repository's own folder passes", async () => {
  const result = await checkNext(resolve(dirname(import.meta.dir)), nodeNextFiles)
  expect(result).toMatchObject({ kind: "checked", violations: [] })
})
