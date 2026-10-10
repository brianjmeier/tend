import type { RuleReads, Source } from "./reads"

export const stationOf = (path: string): string | null => path.match(/^(examples\/stations\/[^/]+\/stations\/[^/]+)\//)?.[1] ?? null

const location = ({ at, via }: RuleReads) => at === via ? at : `${at} (via ${via})`
const pathsOf = ({ reads }: RuleReads) => [...new Set(reads)].sort()

export const generateReadsFile = (rules: readonly RuleReads[]): string => {
  const named = new Map<string, RuleReads>()
  const problems: string[] = []
  for (const rule of rules) {
    const previous = named.get(rule.name)
    if (previous === undefined) named.set(rule.name, rule)
    else if (JSON.stringify(pathsOf(previous)) !== JSON.stringify(pathsOf(rule))) problems.push(`rule ${rule.name} has different closure-root reads at ${location(previous)} and ${location(rule)}`)
  }
  if (problems.length > 0) throw new Error(problems.join("\n"))
  const rows = [...named.keys()].sort().map(name => `  ${JSON.stringify(name)}: [${pathsOf(named.get(name)!).map(path => JSON.stringify(path)).join(", ")}],`)
  return ["export const READS = {", ...rows, "} as const", ""].join("\n")
}

export const checkReadsFiles = (rules: readonly RuleReads[], sources: readonly Source[]): string[] => {
  const stations = new Map<string, RuleReads[]>()
  for (const rule of rules) {
    const station = stationOf(rule.via)
    if (station === null) throw new Error(`Rule outside a station: ${rule.via}`)
    const found = stations.get(station) ?? []
    found.push(rule)
    stations.set(station, found)
  }
  const problems: string[] = []
  for (const [station, definitions] of [...stations].sort(([a], [b]) => a.localeCompare(b))) {
    let expected: string
    try {
      expected = generateReadsFile(definitions)
    } catch (error) {
      if (!(error instanceof Error)) throw error
      problems.push(...error.message.split("\n").map(message => `${station}: ${message}`))
      continue
    }
    const file = sources.find(({ path }) => path === `${station}/rules.reads.ts`)
    if (file === undefined) problems.push(`${station}: missing rules.reads.ts; run bun run station-rules write ${station}`)
    else if (file.text !== expected) problems.push(`${station}: stale rules.reads.ts; run bun run station-rules write ${station}`)
  }
  return problems
}
