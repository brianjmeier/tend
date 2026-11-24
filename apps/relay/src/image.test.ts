import { expect, test } from "bun:test"
import { dirname, relative, resolve } from "node:path"

const RELAY = resolve(import.meta.dir, "..")
const REPOSITORY = resolve(RELAY, "../..")
const MAIN = "apps/relay/src/main.ts"
const PLATFORM = /^(node|bun):/

type Rule = { readonly include: boolean; readonly glob: Bun.Glob }

const recipe = async (): Promise<readonly string[]> => (await Bun.file(resolve(RELAY, "Dockerfile")).text()).split("\n").map((line) => line.trim())

const rules = async (): Promise<readonly Rule[]> =>
  (await Bun.file(resolve(RELAY, "Dockerfile.dockerignore")).text())
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"))
    .map((line) => ({ include: line.startsWith("!"), glob: new Bun.Glob(line.replace(/^!/, "")) }))

const sent = (path: string, kept: readonly Rule[]): boolean => kept.reduce((include, rule) => (rule.glob.match(path) ? rule.include : include), true)

const copied = (lines: readonly string[]): readonly (readonly [string, string])[] =>
  lines.filter((line) => line.startsWith("COPY ")).map((line) => {
    const [source, destination] = line.slice("COPY ".length).trim().split(/\s+/)
    return [source!, destination!] as const
  })

const transpiler = new Bun.Transpiler({ loader: "ts" })

const fileOf = async (from: string, specifier: string): Promise<string | null> => {
  const base = resolve(REPOSITORY, dirname(from), specifier)
  const candidates = specifier.endsWith(".ts") ? [base] : [`${base}.ts`, resolve(base, "index.ts")]
  const found = await Promise.all(candidates.map((path) => Bun.file(path).exists()))
  const at = found.indexOf(true)
  return at === -1 ? null : relative(REPOSITORY, candidates[at] ?? "")
}

const imported = async (): Promise<string[]> => {
  const reached = new Set<string>()
  const walk = async (path: string): Promise<void> => {
    if (reached.has(path)) return
    reached.add(path)
    const text = await Bun.file(resolve(REPOSITORY, path)).text()
    for (const { path: specifier } of transpiler.scanImports(text)) {
      const file = specifier.startsWith(".") ? await fileOf(path, specifier) : null
      if (file !== null) await walk(file)
      else if (specifier.startsWith(".")) reached.add(`${path} imports ${specifier}, which is no file`)
      else if (!PLATFORM.test(specifier)) reached.add(`node_modules/${specifier}`)
    }
  }
  await walk(MAIN)
  return [...reached].sort()
}

const held = async (): Promise<ReadonlySet<string>> => {
  const kept = await rules()
  const sources = copied(await recipe()).map(([source]) => source)
  const files = (await Promise.all(["apps/relay/**/*", "packages/**/*"].map((pattern) => Array.fromAsync(new Bun.Glob(pattern).scan({ cwd: REPOSITORY, onlyFiles: true }))))).flat()
  return new Set(files.filter((path) => sources.some((source) => path.startsWith(`${source}/`)) && sent(path, kept)))
}

test("the relay's image holds exactly the files the relay imports, and the relay imports nothing from node_modules, so it starts with no install step", async () => {
  const image = [...(await held())].sort()
  const reached = await imported()
  expect([image, reached.filter((path) => path.includes("node_modules")), reached.includes(MAIN)]).toEqual([reached, [], true])
})

test("the image copies each folder to the same path under one work folder, installs nothing, and runs the relay's program", async () => {
  const lines = await recipe()
  const run = lines.find((line) => line.startsWith("ENTRYPOINT ")) ?? ""
  expect([
    lines.filter((line) => line.startsWith("WORKDIR ")),
    copied(lines).filter(([source, destination]) => destination !== `./${source}`),
    lines.filter((line) => line.startsWith("RUN ")),
    run.includes(MAIN),
    run.includes("--host 0.0.0.0"),
  ]).toEqual([["WORKDIR /tend"], [], [], true, true])
})

test("the image holds no test, no test support and nothing of the app, the daemon or Cloudflare", async () => {
  const image = [...(await held())]
  expect(image.filter((path) => /\.test\.ts$|test-support|^apps\/(app|daemon)\/|worker\.ts$|alarm\.ts$|wrangler/.test(path))).toEqual([])
})
