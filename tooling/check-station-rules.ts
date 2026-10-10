import { basename, join, resolve } from "node:path"
import { loadStationSources } from "./station-rules/load"
import { analyzeClosureReads, lintStationRules, type AnalysisInput, type Source } from "./station-rules/reads"
import { checkReadsFiles } from "./station-rules/reads-file"

export type StationSource = Source
export type StationTree = () => Promise<AnalysisInput>
export type RuleCount = { readonly rule: string; readonly at: readonly string[] }

type Rule = { readonly name: string; readonly pattern: RegExp; readonly appliesTo: (path: string) => boolean }

const STATIONS = "examples/stations"
const isStationSource = (path: string) => /^examples\/stations\/[^/]+\/stations\/.+\.tsx?$/.test(path) && !/\.test\.|\.d\.ts$|\/lib\/|\/rules\.reads\.ts$/.test(path)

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
  if (now.entries.length === 0) return [`no station sources under ${STATIONS}/*/stations/`]
  const input = { ...now, entries: now.entries.filter(path => !path.endsWith("/rules.reads.ts")) }
  const entryPaths = new Set(input.entries)
  const decisions = countStationRules(input.sources.filter(({ path }) => entryPaths.has(path)))
    .filter((count) => count.at.length > 0)
    .map((count) => [`${count.rule} appears ${timesOf(count.at.length)}; station code reaches decisions through the rules engine:`, ...count.at.map((at) => `  ${at}`)].join("\n"))
  return [...decisions, ...new Set(lintStationRules(input).map(({ finding }) => finding)), ...checkReadsFiles(analyzeClosureReads(input), input.sources)]
}

export const workingTree = (root: string): StationTree => async () => {
  try {
    const loaded = await loadStationSources(root, STATIONS)
    return { ...loaded, entries: loaded.entries.filter((path) => isStationSource(path) && !path.split("/").some((part) => part === "node_modules" || part.startsWith("."))) }
  } catch (error) {
    if (((error as NodeJS.ErrnoException).code === "ENOENT" && (error as NodeJS.ErrnoException).path === join(root, STATIONS)) || (error instanceof Error && error.message === `No station sources: ${STATIONS}`)) return { sources: [], libs: [], links: [], entries: [] }
    throw error
  }
}

if (import.meta.main) {
  const flags = process.argv.slice(2).filter((arg) => arg.startsWith("--"))
  const named = process.argv.slice(2).filter((arg) => !arg.startsWith("--"))
  const root = resolve(named[0] ?? join(import.meta.dir, ".."))
  if (flags.includes("--counts")) {
    const loaded = await workingTree(root)()
    const entries = new Set(loaded.entries)
    console.log(countStationRules(loaded.sources.filter(({ path }) => entries.has(path))).map((count) => `${count.at.length}\t${count.rule}`).join("\n"))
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
