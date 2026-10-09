import { readdir, readFile } from "node:fs/promises"
import { basename, join, resolve } from "node:path"

export type StationSource = { readonly path: string; readonly text: string }
export type StationTree = () => Promise<readonly StationSource[]>
export type RuleCount = { readonly rule: string; readonly at: readonly string[] }

type Rule = { readonly name: string; readonly pattern: RegExp; readonly appliesTo: (path: string) => boolean }

const STATIONS = "examples/stations"
const isStationSource = (path: string) => /^examples\/stations\/[^/]+\/stations\/.+\.tsx?$/.test(path) && !/\.test\.|\.d\.ts$|\/lib\//.test(path)

const anywhere = () => true
const outside = (file: string) => (path: string) => basename(path) !== file
const isPrsComponent = (path: string) => path.includes("/stations/prs/") && path.endsWith(".tsx")

const RULES: readonly Rule[] = [
  { name: ".holds(", pattern: /\.holds\(/g, appliesTo: anywhere },
  { name: "SITUATIONS.find", pattern: /SITUATIONS\.find/g, appliesTo: anywhere },
  { name: "?? SITUATIONS[", pattern: /\?\? SITUATIONS\[/g, appliesTo: anywhere },
  { name: "selectSnapshot(", pattern: /selectSnapshot\(/g, appliesTo: anywhere },
  { name: "evaluateSnapshot(", pattern: /evaluateSnapshot\(/g, appliesTo: anywhere },
  { name: "plate: \" outside view.ts", pattern: /plate: "/g, appliesTo: outside("view.ts") },
  { name: ".plate in a prs .tsx", pattern: /\.plate\b/g, appliesTo: isPrsComponent },
  { name: "Record<Plate, outside view-presentation.ts", pattern: /Record<Plate,/g, appliesTo: outside("view-presentation.ts") },
  { name: "Record<NonNullable<Press>, outside view-presentation.ts", pattern: /Record<NonNullable<Press>,/g, appliesTo: outside("view-presentation.ts") },
]

const lineOf = (text: string, index: number) => text.slice(0, index).split("\n").length

export const countStationRules = (sources: readonly StationSource[]): readonly RuleCount[] => {
  const ordered = [...sources].sort((a, b) => a.path.localeCompare(b.path))
  return RULES.map((rule) => ({
    rule: rule.name,
    at: ordered.filter((source) => rule.appliesTo(source.path)).flatMap((source) => [...source.text.matchAll(rule.pattern)].map((match) => `${source.path}:${lineOf(source.text, match.index)}`)),
  }))
}

const timesOf = (count: number) => (count === 1 ? "once" : `${count} times`)

export const checkStationRules = async (here: StationTree): Promise<readonly string[]> => {
  const now = await here()
  if (now.length === 0) return [`no station sources under ${STATIONS}/*/stations/`]
  return countStationRules(now)
    .filter((count) => count.at.length > 0)
    .map((count) => [`${count.rule} appears ${timesOf(count.at.length)}; station code reaches decisions through the rules engine:`, ...count.at.map((at) => `  ${at}`)].join("\n"))
}

export const workingTree = (root: string): StationTree => async () => {
  const entries = await readdir(join(root, STATIONS), { recursive: true, withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return []
    throw error
  })
  const paths = entries
    .filter((entry) => entry.isFile())
    .map((entry) => `${entry.parentPath.slice(root.length + 1)}/${entry.name}`)
    .filter((path) => isStationSource(path) && !path.split("/").some((part) => part === "node_modules" || part.startsWith(".")))
  return Promise.all(paths.map(async (path) => ({ path, text: await readFile(join(root, path), "utf8") })))
}

if (import.meta.main) {
  const flags = process.argv.slice(2).filter((arg) => arg.startsWith("--"))
  const named = process.argv.slice(2).filter((arg) => !arg.startsWith("--"))
  const root = resolve(named[0] ?? join(import.meta.dir, ".."))
  if (flags.includes("--counts")) {
    console.log(countStationRules(await workingTree(root)()).map((count) => `${count.at.length}\t${count.rule}`).join("\n"))
  } else {
    const problems = await checkStationRules(workingTree(root))
    if (problems.length > 0) {
      console.error(problems.join("\n"))
      process.exitCode = 1
    } else {
      console.log("No station code decides outside the rules engine.")
    }
  }
}
