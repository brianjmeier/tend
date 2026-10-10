import { pathsIntersect } from "../../examples/stations/brian/lib/rules-engine/check"

export const rulesReading = (reads: Readonly<Record<string, readonly string[]>>, path: string): { name: string; reads: string[] }[] =>
  Object.keys(reads).sort().flatMap(name => {
    const matching = reads[name]!.filter(read => pathsIntersect(read, path)).sort()
    return matching.length === 0 ? [] : [{ name, reads: matching }]
  })
